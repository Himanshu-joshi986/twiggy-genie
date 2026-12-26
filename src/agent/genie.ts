import { convertToModelMessages, createUIMessageStream, dynamicTool, isStepCount, jsonSchema, streamText, toUIMessageStream, type ModelMessage, type ToolSet, type UIMessage, type UIMessageChunk, type UIMessageStreamWriter } from "ai";
import type { Db } from "../lib/db";
import { applyStatedLimits, loadCart } from "../domain/cart";
import type { User } from "../domain/types";
import { buildVocabulary, decide, isExplicitYes, readConversation } from "./intent";
import { configuredModels, modelChain } from "./models";
import { buildPrompt } from "./prompt";
import { OVER_LIMIT, runRules, type Dish } from "./rules";
import { connectTools, type CallTool } from "./tools";

export interface GenieMeta { engine: "llm" | "rules"; model: string; input_tokens: number; output_tokens: number; ms: number }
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
async function history(messages: GenieMessage[]): Promise<ModelMessage[]> {
  const recent = messages.slice(-12);
  const keepToolsFrom = recent.length - 5;
  return convertToModelMessages(
    recent.map((m, i) => ({ ...m, parts: i >= keepToolsFrom || m.role === "user" ? m.parts : m.parts.filter((p) => p.type === "text") })).filter((m) => m.parts.length),
    { ignoreIncompleteToolCalls: true });
}

export function runGenie(db: Db, user: User, messages: GenieMessage[], options: { engine?: "rules"; signal?: AbortSignal; models?: Models } = {}) {
  const startedAt = new Date();
  return createUIMessageStream<GenieMessage>({
    onError: (e) => { console.error("[genie]", e); return "Something went wrong. Please try again."; },
    execute: async ({ writer }) => {
      const userText = textOf(messages.at(-1)!);
      const said = readConversation(messages.filter((m) => m.role === "user").map(textOf));
      const { removed } = await applyStatedLimits(db, user, said);
      // Status updates ("started cooking") are pushed in between and are not part of the conversation.
      const lastReply = messages.findLast((m) => m.role === "assistant" && !m.id.startsWith("update-"));
      const previewShown = showedPreview(lastReply);
      const [cart, vocab, pending] = await Promise.all([loadCart(db, user), loadVocabulary(db), previewShown ? pendingConfirmation(db, user) : null]);
      const decision = decide(userText, {
        cartItems: cart.lines.length, hasPastTurn: !!lastReply, justAsked: !!lastReply && textOf(lastReply).includes("?"), vocabulary: vocab,
      });

      const mcp = await connectTools(db, user, { userText, startedAt, previewShown });
      const used: string[] = [];
      const call: CallTool = async (name, args) => {
        const r = await mcp.call(name, args);
        if (!r.error || (name === "preview_order" && meta.engine === "rules")) used.push(name); // basic mode explains a refused preview itself
        return r;
      };
      const meta: GenieMeta = { engine: "llm", model: "", input_tokens: 0, output_tokens: 0, ms: 0 };
      writer.write({ type: "start" });
      try {
        const models = options.engine === "rules" ? [] : (options.models ?? configuredModels());
        const answered = models.length > 0 && (await answerWithModel(models));
        if (!answered) {
          meta.engine = "rules";
          meta.model = "rules";
          const shown = shownCall(writer, call);
          // If a model died after changing something, do not run the request a second time.
          if (!used.some((t) => MUTATIONS.has(t))) writeText(writer, await runRules({ text: userText, cart, pendingConfirmation: pending, decision, vocabulary: vocab, removed, offered: offeredDishes(lastReply), lastSeen: messages.slice(-7).map(offeredDishes).findLast((d) => d.length)?.[0] }, shown));
          else if (!used.includes("place_order")) writeText(writer, "I lost my train of thought there, but your cart is saved.");
        }
        // The cart must never change without the user seeing the new total, even if the model forgets.
        const lastEdit = used.findLastIndex((t) => CART_EDITS.has(t));
        if (lastEdit >= 0 && !used.slice(lastEdit).some((t) => t === "preview_order" || t === "place_order")) {
          const p = await shownCall(writer, call)("preview_order");
          if (!p.error) writeText(writer, "Here is your updated order. Shall I place it? Say yes to confirm.");
          else if (p.error !== "CART_EMPTY") writeText(writer, p.error === "OVER_STATED_LIMIT" ? OVER_LIMIT : String(p.message));
        }
      } finally {
        await mcp.close();
      }
      meta.ms = Date.now() - startedAt.getTime();
      writer.write({ type: "finish", messageMetadata: meta });

      async function answerWithModel(models: Models): Promise<boolean> {
        const tools: ToolSet = Object.fromEntries(mcp.tools.map((t) => [t.name, dynamicTool({
          description: t.description, inputSchema: jsonSchema(t.inputSchema as Parameters<typeof jsonSchema>[0]),
          execute: (input) => call(t.name, input as Record<string, unknown>),
        })]));
        const confirming = pending !== null && isExplicitYes(userText);
        const result = streamText({
          model: modelChain(models, (id) => { meta.model = id; }),
          instructions: buildPrompt({ user, cart, decision, pendingConfirmation: pending, removed, now: startedAt }),
          messages: await history(messages),
          // No tools at all when the right move is to ask: the model cannot act on a guess.
          ...(decision.mode === "act" && {
            tools, stopWhen: isStepCount(MAX_STEPS),
            prepareStep: ({ stepNumber }: { stepNumber: number }) => (confirming && stepNumber === 0 ? { toolChoice: { type: "tool" as const, toolName: "place_order" } } : {}),
          }),
          temperature: 0.2, maxRetries: 0, abortSignal: options.signal, onError: () => {}, // logged by the chain
        });
        let wroteText = false;
        const parts = toUIMessageStream({ stream: result.stream, sendStart: false, sendFinish: false, sendReasoning: false });
        for await (const part of parts as unknown as AsyncIterable<UIMessageChunk>) {
          if (part.type === "error") return false;
          if (part.type === "text-delta" && part.delta.trim()) wroteText = true;
          writer.write(part as Parameters<typeof writer.write>[0]);
        }
        const usage = await result.usage;
        meta.input_tokens = usage.inputTokens ?? 0;
        meta.output_tokens = usage.outputTokens ?? 0;
        return wroteText || used.length > 0;
      }
    },
  });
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
