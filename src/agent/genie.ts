import { convertToModelMessages, createUIMessageStream, dynamicTool, isStepCount, jsonSchema, streamText, toUIMessageStream, type ModelMessage, type ToolSet, type UIMessage, type UIMessageChunk, type UIMessageStreamWriter } from "ai";
import type { Db } from "../lib/db";
import { constraintsFor, applyStatedLimits, loadCart } from "../domain/cart";
import type { User } from "../domain/types";
import { buildVocabulary, decide, isExplicitYes, onlyStated, readConversation, understoodFully } from "./intent";
import { configuredModels, modelChain } from "./models";
import { buildPrompt } from "./prompt";
import { treatFor } from "../domain/browse";
import { HINGLISH, OVER_LIMIT, runRules, type Dish, listed, type Found } from "./rules";
import { compact, connectTools, type CallTool, type ToolResult } from "./tools";

export interface GenieMeta { engine: "llm" | "rules" | "code"; model: string; input_tokens: number; output_tokens: number; ms: number }
export type GenieMessage = UIMessage<GenieMeta>;

type Models = ReturnType<typeof configuredModels>;

const MAX_STEPS = 8;
const CART_EDITS = new Set(["add_to_cart", "update_cart_item"]);
const MUTATIONS = new Set([...CART_EDITS, "clear_cart", "place_order", "cancel_order"]);

export const textOf = (m: UIMessage) => m.parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).join(" ").trim();

let vocabulary: Promise<Set<string>> | undefined;
const loadVocabulary = (db: Db) =>
  (vocabulary ??= db.query<{ n: string }>("select distinct name n from dishes union select name from restaurants union select distinct cuisine from restaurants")
    .then((r) => buildVocabulary(r.rows.map((x) => x.n)))
    .catch((e) => { vocabulary = undefined; throw e; }));

/** Recent turns only, with tool results kept for the last two replies: enough for "the second one", within free-tier limits. */
async function history(messages: GenieMessage[], tools: ToolSet): Promise<ModelMessage[]> {
  const recent = messages.slice(-12);
  const keepToolsFrom = recent.length - 5;
  return convertToModelMessages(
    recent.map((m, i) => ({ ...m, parts: i >= keepToolsFrom || m.role === "user" ? m.parts : m.parts.filter((p) => p.type === "text") })).filter((m) => m.parts.length),
    { ignoreIncompleteToolCalls: true, tools });
}

export function runGenie(db: Db, user: User, messages: GenieMessage[], options: { engine?: "rules"; signal?: AbortSignal; models?: Models } = {}) {
  const startedAt = new Date();
  return createUIMessageStream<GenieMessage>({
    onError: (e) => { console.error("[genie]", e); return "Something went wrong. Please try again."; },
    execute: async ({ writer }) => {
      const userText = textOf(messages.at(-1)!);
      const userTexts = messages.filter((m) => m.role === "user").map(textOf);
      const said = readConversation(userTexts);
      const { removed } = await applyStatedLimits(db, user, said);
      // Status updates ("started cooking") are pushed in between and are not part of the conversation.
      const lastReply = messages.findLast((m) => m.role === "assistant" && !m.id.startsWith("update-"));
      const previewShown = showedPreview(lastReply);
      const [cart, vocab, pending] = await Promise.all([loadCart(db, user), loadVocabulary(db), previewShown ? pendingConfirmation(db, user) : null]);
      const decision = decide(userText, {
        cartItems: cart.lines.length, hasPastTurn: !!lastReply, justAsked: !!lastReply && textOf(lastReply).includes("?"), vocabulary: vocab,
      });

      if (decision.mode === "ask" && decision.question.includes("a dessert")) decision.question = decision.question.replace("a dessert", (await treatFor(db, user, constraintsFor(user, cart.row))).en);

      const mcp = await connectTools(db, user, { userText, startedAt, previewShown });
      const used: string[] = [];
      let shownPreview: ToolResult | undefined;
      let untrue = false;
      // Everything the model may quote a price from: what tools returned, the cart, and the user's own words.
      const seen: unknown[] = [user.budget, cart.total, cart.row.max_total, cart.lines.map((l) => [l.dish.price, l.dish.price * l.quantity]), messages.slice(-12).map((m) => (m.role === "user" ? textOf(m) : m.parts.filter((p) => p.type === "dynamic-tool")))];
      const call: CallTool = async (name, args) => {
        const r = await mcp.call(name, args);
        seen.push(r);
        if (name === "preview_order" && !r.error) shownPreview = r;
        if (!r.error || (name === "preview_order" && meta.engine !== "llm")) used.push(name); // code explains a refused preview itself
        return r;
      };
      const meta: GenieMeta = { engine: "llm", model: "", input_tokens: 0, output_tokens: 0, ms: 0 };
      writer.write({ type: "start" });
      try {
        const models = options.engine === "rules" ? [] : (options.models ?? configuredModels());
        // The model is for messages that need understanding. Greetings, a plain yes, "make it two" and "masala dosa under 300" do not.
        const byCode = decision.mode !== "act" || isExplicitYes(userText) || (understoodFully(userText, vocab) && !(lastReply?.metadata?.engine === "llm" && /\b(?:first|second|third)\b/i.test(userText))); // "the first one" in a list that a model wrote is the model's to resolve
        const answered = models.length > 0 && !byCode && ((await answerWithModel(models)) || (untrue && !used.some((t) => MUTATIONS.has(t)) && (await answerWithModel(models, CORRECTION))));
        if (!answered) {
          meta.engine = meta.model = byCode && options.engine !== "rules" ? "code" : "rules";
          const shown = shownCall(writer, call);
          // If a model died after changing something, do not run the request a second time.
          if (!used.some((t) => MUTATIONS.has(t))) writeText(writer, await runRules({ text: userText, cart, pendingConfirmation: pending, decision, vocabulary: vocab, removed, offered: offeredDishes(lastReply), lastSeen: messages.slice(-7).map(offeredDishes).findLast((d) => d.length)?.[0] }, shown));
          else if (!used.includes("preview_order")) writeText(writer, "I lost my train of thought there, but your cart is saved.");
        }
        if (shownPreview && meta.engine === "llm") writeText(writer, summary(shownPreview, userText, removed));
        // The cart must never change without the user seeing the new total, even if the model forgets.
        const lastEdit = used.findLastIndex((t) => CART_EDITS.has(t));
        if (lastEdit >= 0 && !used.slice(lastEdit).some((t) => t === "preview_order" || t === "place_order")) {
          const p = await shownCall(writer, call)("preview_order");
          if (!p.error) writeText(writer, summary(p, userText, removed));
          else if (p.error !== "CART_EMPTY") writeText(writer, p.error === "OVER_STATED_LIMIT" ? OVER_LIMIT : String(p.message));
        }
      } finally {
        await mcp.close();
      }
      meta.ms = Date.now() - startedAt.getTime();
      writer.write({ type: "finish", messageMetadata: meta });

      async function answerWithModel(models: Models, correction?: string): Promise<boolean> {
        const tools: ToolSet = Object.fromEntries(mcp.tools.filter((t) => !NOT_FOR_MODEL.has(t.name)).map((t) => [t.name, dynamicTool({
          description: t.description, inputSchema: jsonSchema(t.inputSchema as Parameters<typeof jsonSchema>[0]),
          execute: (input) => call(t.name, onlyStated(t.name, (input ?? {}) as Record<string, unknown>, userTexts)),
          toModelOutput: ({ output }) => ({ type: "text", value: compact(t.name, output as ToolResult) }), // the screen gets it all, the model a digest
        })]));
        const result = streamText({
          model: modelChain(models, (id) => { meta.model = id; }),
          instructions: buildPrompt({ user, cart, decision, previewWaiting: pending !== null, removed, now: startedAt }) + (correction ? `\n\n${correction}` : ""),
          messages: await history(messages, tools),
          // No tools at all when the right move is to ask: the model cannot act on a guess.
          ...(decision.mode === "act" && {
            // Once the preview is out, code states the price and asks. That saves a request and cannot misquote it.
            ...(correction && { prepareStep: ({ stepNumber }: { stepNumber: number }) => (stepNumber === 0 ? { toolChoice: "required" as const } : {}) }),
            tools, stopWhen: [isStepCount(MAX_STEPS), () => shownPreview !== undefined],
          }),
          temperature: 0.2, maxOutputTokens: 900, maxRetries: 0, abortSignal: options.signal, onError: () => {}, // logged by the chain
        });
        // Text streams a sentence at a time, each one checked first, so that a made-up price never reaches the screen.
        const textId = `t${++counter}`;
        let waiting = "";
        let shown = false;
        untrue = false;
        const flush = (all: boolean) => {
          for (;;) {
            const cut = all ? waiting.length : (waiting.match(SENTENCE)?.[0].length ?? 0);
            if (!cut || untrue) return;
            const sentence = waiting.slice(0, cut);
            waiting = waiting.slice(cut);
            if (!isGrounded(sentence, seen)) { untrue = true; return; }
            // After a cart change the app shows the preview and says the rest itself.
            if (used.some((t) => CART_EDITS.has(t))) continue;
            const delta = shown ? tidy(sentence) : tidy(sentence).trimStart();
            if (!delta) continue;
            if (!shown) writer.write({ type: "text-start", id: textId });
            shown = true;
            writer.write({ type: "text-delta", id: textId, delta });
          }
        };
        const parts = toUIMessageStream({ stream: result.stream, sendStart: false, sendFinish: false, sendReasoning: false });
        let failed = false;
        for await (const part of parts as unknown as AsyncIterable<UIMessageChunk>) {
          if (part.type === "error") { failed = true; break; }
          if (part.type === "text-delta") { waiting += part.delta; flush(false); }
          if (part.type === "text-end") { waiting += "\n"; flush(true); }
          if (part.type.startsWith("text-")) continue;
          // Show the call that was really made, after unasked-for filters were removed.
          if (part.type === "tool-input-available") part.input = onlyStated(part.toolName, (part.input ?? {}) as Record<string, unknown>, userTexts);
          writer.write(part as Parameters<typeof writer.write>[0]);
        }
        if (untrue) console.warn(`[genie] ${meta.model} made something up, reply dropped`);
        if (shown) {
          if (untrue) {
            // The rest of the reply was made up. Finish it with real dishes, so that it never ends in an empty promise.
            const fromSearch = (r?: ToolResult) => [r?.results, r?.alternatives].map((x) => (x ?? []) as Found[]).find((x) => x.length) ?? [];
            let real = seen.map((r) => fromSearch(r as ToolResult)).findLast((x) => x.length);
            real ??= fromSearch(await shownCall(writer, call)("search_restaurants", { limit: 5 }));
            writer.write({ type: "text-delta", id: textId, delta: real.length ? `You could have ${listed(real)}. Which one?` : "Name a dish and I'll look it up." });
          }
          writer.write({ type: "text-end", id: textId });
        }
        if (failed) return shown;
        const usage = await result.usage;
        meta.input_tokens += usage.inputTokens ?? 0;
        meta.output_tokens += usage.outputTokens ?? 0;
        return shown || shownPreview !== undefined || (!untrue && used.length > 0);
      }
    },
  });
}

const CORRECTION = "Your last draft stated a price or an order that no tool returned, so it was thrown away. Look it up with a tool now and say only what the tool returns.";

/** Internal ids mean nothing to a person. */
const tidy = (text: string) => text.replace(/\s*[[(](?:id:?\s*)?[DR]\d{3,4}[\])]|\b[DR]\d{3,4}\b[:,]?\s*/g, "");
/** Up to the end of a sentence or line. "Rs. 200" is not two sentences, or the price would lose its unit. */
const SENTENCE = /^[\s\S]*?(?:(?<!\brs)[.!?]\s+|\n+)/i;

/** False if a reply quotes a rupee amount nobody has seen, or claims an order that the model cannot have placed. */
export function isGrounded(reply: string, seen: unknown[]) {
  const text = reply.replace(/(\d),(?=\d{3})/g, "$1");
  if (/\b(?:order (?:is|has been|was) (?:placed|confirmed)|i(?:'ve| have)? (?:placed|ordered)|order (?:ho gaya|kar diya))\b/i.test(text)) return false;
  const known = new Set(JSON.stringify(seen).replace(/(\d),(?=\d{3}\b)/g, "$1").match(/\d+/g));
  return [...text.matchAll(/(?:₹|\brs\.?|\binr)\s*(\d+)|(\d+)\s*(?:₹|rupees|rupaye)/gi)].every((m) => known.has(m[1] ?? m[2]));
}

/** Only a plain "yes" places an order, and code handles that. The cart is already in the prompt. */
const NOT_FOR_MODEL = new Set(["place_order", "view_cart"]);

function summary(p: ToolResult, userText: string, removed: string[]) {
  const cart = p.cart as { items: { name: string; quantity: number }[]; total: number; eta_minutes: number; restaurant: { name: string } };
  const order = `${cart.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")} from ${cart.restaurant.name}: ₹${cart.total}, about ${cart.eta_minutes} min.`;
  const hinglish = HINGLISH.test(userText);
  return `${removed.length ? `I removed ${removed.join(", ")} because of what you avoid. ` : ""}${order} ${hinglish ? "Order kar doon? Haan bol do." : "Shall I place the order? Say yes to confirm."}`;
}

async function pendingConfirmation(db: Db, user: User) {
  const { rows } = await db.query<{ id: string }>("select id from confirmations where user_id = $1 and used_at is null and expires_at > now() order by created_at desc limit 1", [user.id]);
  return rows[0]?.id ?? null;
}

const outputOf = (m: GenieMessage | undefined, tool: string) =>
  (m?.parts.findLast((p) => p.type === "dynamic-tool" && p.toolName === tool && p.state === "output-available") as { output: Record<string, unknown> } | undefined)?.output;
const showedPreview = (m: GenieMessage | undefined) => !!outputOf(m, "preview_order")?.confirmation_id || outputOf(m, "place_order")?.status === "NEEDS_SECOND_CONFIRMATION";

/** The options in the last reply, in the order they were read out, so that "the first one" means something. */
function offeredDishes(m: GenieMessage | undefined): Dish[] {
  const search = outputOf(m, "search_restaurants") as { results?: { dishes: Dish[] }[]; alternatives?: { dishes: Dish[] }[] } | undefined;
  if (outputOf(m, "add_to_cart")?.items) return []; // it already chose one
  return (search?.results?.length ? search.results : (search?.alternatives ?? [])).map((r) => r.dishes[0]);
}

type Writer = UIMessageStreamWriter<GenieMessage>;
let counter = 0;
function writeText(writer: Writer, text: string) {
  const id = `t${++counter}`;
  writer.write({ type: "text-start", id });
  for (const delta of text.match(/\S+\s*/g) ?? []) writer.write({ type: "text-delta", id, delta });
  writer.write({ type: "text-end", id });
}
/** Tool calls made by code instead of a model show up in the same trace. */
const shownCall = (writer: Writer, call: CallTool): CallTool => async (toolName, args = {}) => {
  const toolCallId = `c${Date.now()}-${++counter}`;
  writer.write({ type: "tool-input-available", toolCallId, toolName, input: args, dynamic: true });
  const output = await call(toolName, args);
  writer.write({ type: "tool-output-available", toolCallId, output, dynamic: true });
  return output;
};
