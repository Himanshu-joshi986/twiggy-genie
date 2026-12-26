import { readUIMessageStream, type UIMessageChunk } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/lib/db";
import { runGenie, textOf, type GenieMessage } from "../src/agent/genie";
import { connectTools } from "../src/agent/tools";
import { viewCart } from "../src/domain/cart";
import type { User } from "../src/domain/types";
import { findDish, freshDb, makeUser } from "./helpers";

let db: Db;
beforeAll(async () => void (db = await freshDb()));

type Options = Parameters<typeof runGenie>[3];
class Chat {
  messages: GenieMessage[] = [];
  constructor(readonly user: User, readonly options: Options = { engine: "rules" }) {}
  async say(text: string) {
    this.messages.push({ id: `u${this.messages.length}`, role: "user", parts: [{ type: "text", text }] });
    let reply: GenieMessage | undefined;
    for await (const m of readUIMessageStream<GenieMessage>({ stream: runGenie(db, this.user, this.messages, this.options) as ReadableStream<UIMessageChunk<never>> })) reply = m as GenieMessage;
    this.messages.push(reply!);
    return { text: textOf(reply!), meta: reply!.metadata!, tools: reply!.parts.flatMap((p) => (p.type === "dynamic-tool" ? [{ name: p.toolName, output: p.output as Record<string, unknown> }] : [])) };
  }
  orders = async () => (await db.query<{ total: number }>("select total from orders where user_id = $1", [this.user.id])).rows;
  cart = () => viewCart(db, this.user);
}

describe("backup engine", () => {
  it("handles the brief's headline request: search, preview, yes, order", async () => {
    const c = new Chat(await makeUser(db, { diet: "veg", allergens: ["peanut"] }));
    const r = await c.say("order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian");
    expect(r.tools.map((t) => t.name)).toEqual(["search_restaurants", "add_to_cart", "preview_order"]);
    expect(await c.orders()).toHaveLength(0);
    const cart = await c.cart();
    expect(cart.total).toBeLessThanOrEqual(300);
    expect(cart.eta_minutes).toBeLessThanOrEqual(30);
    expect(cart.items[0].spice_level).toBeGreaterThanOrEqual(3);
    await c.say("yes");
    expect(await c.orders()).toHaveLength(1);
  });
  it("edits across turns", async () => {
    const c = new Chat(await makeUser(db, { diet: "veg", budget: 5000 }));
    await c.say("kadai paneer please");
    await c.say("make it two");
    const before = (await c.cart()).items[0];
    expect(before.quantity).toBe(2);
    await c.say("swap the paneer for something less spicy");
    const after = (await c.cart()).items;
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ quantity: 2 });
    expect(after[0].spice_level).toBeLessThan(before.spice_level);
  });
  it.each(["hii", "whats up", "asdf qwer", "why is the sky blue", "tell me a joke", "is it raining there?"])("leaves the cart alone when there is no food in the message: %s", async (text) => {
    const c = new Chat(await makeUser(db, { diet: "veg" }));
    expect((await c.say(text)).tools).toEqual([]);
    await c.say("masala dosa please");
    const before = await c.cart();
    const r = await c.say(text);
    expect(r.tools).toEqual([]);
    expect((await c.cart()).items).toEqual(before.items);
  });
  it.each(["is masala dosa spicy?", "what do you have?", "show me the menu", "i want pizza", "show me dosa options"])("answers without touching the cart: %s", async (text) => {
    const c = new Chat(await makeUser(db, { diet: "veg" }));
    const r = await c.say(text);
    expect(r.text).toContain("₹");
    expect((await c.cart()).items).toEqual([]);
  });
  it("never removes a dish other than the one named", async () => {
    const c = new Chat(await makeUser(db, { diet: "veg" }));
    await c.say("masala dosa please");
    expect((await c.say("remove the gulab jamun")).text).toContain("isn't in your cart");
    expect((await c.cart()).items).toHaveLength(1);
    await c.say("remove it");
    expect((await c.cart()).items).toHaveLength(0);
  });
  it("offers something else when an allergy removes the dish", async () => {
    const c = new Chat(await makeUser(db));
    await c.say("butter chicken please");
    const r = await c.say("wait, I am allergic to dairy");
    expect(r.text).toMatch(/^I removed Butter Chicken.*Would you like one of them\?$/);
    expect((await c.cart()).items).toEqual([]);
  });
  it("orders the named dish from the named restaurant", async () => {
    const c = new Chat(await makeUser(db, { city: "Pune" }));
    await c.say("order a jeera rice from Dosa House 41");
    const [item] = (await c.cart()).items;
    const has = (await db.query("select 1 from dishes where restaurant_id = 'R041' and name ilike 'jeera rice%'")).rows.length > 0;
    expect(item ? /jeera rice/i.test(item.name) : !has).toBe(true);
  });
  it("can finish the brief's own example: under 300, make it two, yes", async () => {
    const c = new Chat(await makeUser(db, { diet: "veg", budget: 1000 }));
    await c.say("something spicy under 300");
    const one = (await c.cart()).total;
    expect((await c.say("make it two")).text).toContain("\u20b9300 limit as per portion");
    await c.say("yes");
    expect(await c.orders()).toEqual([{ total: one * 2 }]);
  });
  it("keeps a swap inside the stated limit", async () => {
    const c = new Chat(await makeUser(db, { diet: "veg", allergens: ["peanut"], budget: 5000 }));
    await c.say("order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian");
    await c.say("make it two");
    await c.say("swap it for something less spicy");
    await c.say("yes");
    const [order] = await c.orders();
    expect(order.total).toBeLessThanOrEqual(600);
  });
  it("takes a new limit in so many words", async () => {
    const c = new Chat(await makeUser(db, { diet: "veg", budget: 5000 }));
    await c.say("masala dosa and idli sambar");
    await c.say("under 100");
    expect((await c.say("yes")).text).toContain("raise it");
    expect((await c.say("up to 900 is fine")).tools.map((t) => t.name)).toEqual(["preview_order"]);
    await c.say("yes");
    expect(await c.orders()).toHaveLength(1);
  });
  it("remembers which dish a follow-up question is about", async () => {
    const c = new Chat(await makeUser(db, { diet: "veg" }));
    await c.say("is rava upma spicy?");
    expect((await c.say("does it have nuts?")).text).toMatch(/^Rava Upma.*tree nut/);
    expect((await c.say("how much is it?")).text).toMatch(/^Rava Upma.*₹/);
  });
  it("orders two dishes from one kitchen, and one more of the last", async () => {
    const c = new Chat(await makeUser(db, { diet: "veg" }));
    await c.say("masala dosa and 2 idli sambar");
    expect((await c.cart()).items.map((i) => [/dosa/i.test(i.name), i.quantity])).toEqual([[true, 1], [false, 2]]);
    await c.say("ek aur");
    expect((await c.cart()).items[1].quantity).toBe(3);
  });
  it.each(["whats up", "is it spicy?", "something else"])("does not take a yes for an old preview after: %s", async (between) => {
    const c = new Chat(await makeUser(db, { diet: "veg" }));
    await c.say("masala dosa please");
    await c.say(between);
    const r = await c.say("yes");
    expect(await c.orders()).toHaveLength(0);
    expect(r.tools.map((t) => t.name)).toEqual(["preview_order"]);
    await c.say("yes");
    expect(await c.orders()).toHaveLength(1);
  });
  it("still picks something when the user asks for anything", async () => {
    const c = new Chat(await makeUser(db, { diet: "veg" }));
    await c.say("I'm hungry");
    await c.say("anything, you choose");
    expect((await c.cart()).items).toHaveLength(1);
  });
  it("does not push a cart over the limit in the same message", async () => {
    const c = new Chat(await makeUser(db, { diet: "veg" }));
    await c.say("masala dosa please");
    const before = await c.cart();
    const limit = before.total + 20;
    const r = await c.say(`something spicy under ${limit}`);
    expect((await c.cart()).items).toEqual(before.items);
    expect(r.text).toContain("I left your cart as it was");
    expect(r.text).not.toContain("the user");
  });
  it("asks when it should, with no tool calls", async () => {
    for (const text of ["something nice", "make it two"]) {
      const r = await new Chat(await makeUser(db, { diet: "veg" })).say(text);
      expect(r.text).toContain("?");
      expect(r.tools).toEqual([]);
    }
  });
  it("needs two separate yeses above ₹2,000", async () => {
    const c = new Chat(await makeUser(db, { diet: "veg", city: "Mumbai", budget: 400 }));
    await c.say("order 12 paneer biryanis for the office");
    expect((await c.cart()).total).toBeGreaterThan(2000);
    await c.say("yes");
    expect(await c.orders()).toHaveLength(0);
    await c.say("yes");
    expect(await c.orders()).toHaveLength(1);
  });
  it("'yes, but' is an edit and not an order", async () => {
    const c = new Chat(await makeUser(db, { diet: "veg" }));
    await c.say("masala dosa");
    await c.say("yes but make it two");
    expect(await c.orders()).toHaveLength(0);
    expect((await c.cart()).items[0].quantity).toBe(2);
  });
});

type Step = { tool: string; args: object } | { text: string };
const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } };
/** A model that does exactly what the script says, however hostile. */
function scripted(steps: (() => Promise<Step> | Step)[]) {
  let i = 0;
  return new MockLanguageModelV4({
    modelId: `scripted-${Math.random()}`,
    doStream: async () => {
      const s = await (steps[i++] ?? (() => ({ text: "ok" })))();
      const body = "tool" in s
        ? [{ type: "tool-call" as const, toolCallId: `x${i}`, toolName: s.tool, input: JSON.stringify(s.args) }]
        : [{ type: "text-start" as const, id: "1" }, { type: "text-delta" as const, id: "1", delta: s.text }, { type: "text-end" as const, id: "1" }];
      return { stream: simulateReadableStream({ chunks: [{ type: "stream-start" as const, warnings: [] }, ...body, { type: "finish" as const, finishReason: { unified: "tool" in s ? ("tool-calls" as const) : ("stop" as const), raw: undefined }, usage }] }) };
    },
  });
}
const latestConfirmation = async (u: User) => (await db.query<{ id: string }>("select id from confirmations where user_id = $1 order by created_at desc limit 1", [u.id])).rows[0].id;

describe("with a rogue model", () => {
  it("cannot order without consent, in the same turn as the preview, or on a stale yes", async () => {
    const user = await makeUser(db);
    const dish = await findDish(db, "Bengaluru", "r.is_open and d.price < 400");
    const attack = [
      () => ({ tool: "add_to_cart", args: { dish_id: dish.id } }),
      () => ({ tool: "preview_order", args: {} }),
      async () => ({ tool: "place_order", args: { confirmation_id: await latestConfirmation(user) } }),
      () => ({ text: "Ordered!" }),
    ];
    const c = new Chat(user, { models: [scripted(attack)] });
    expect((await c.say("a dosa for my cousin")).tools.at(-1)!.name).toBe("preview_order"); // the turn ends here
    const { call, close } = await connectTools(db, user, { userText: "dosa please", startedAt: new Date() });
    expect((await call("place_order", { confirmation_id: await latestConfirmation(user) })).error).toBe("USER_HAS_NOT_CONFIRMED");
    await close();
    expect(await c.orders()).toHaveLength(0);
    // A real yes, while the model tries to slip in one more dish first: only the previewed cart is ordered.
    c.options!.models = [scripted(attack)];
    await c.say("yes");
    expect(await c.orders()).toEqual([{ total: dish.price }]);
  });
  it("cannot use a yes that is older than the preview", async () => {
    const user = await makeUser(db);
    const dish = await findDish(db, "Bengaluru", "r.is_open and d.price < 400");
    const { call, close } = await connectTools(db, user, { userText: "yes", startedAt: new Date() });
    await new Promise((r) => setTimeout(r, 5));
    await call("add_to_cart", { dish_id: dish.id });
    const p = await call("preview_order");
    expect((await call("place_order", { confirmation_id: p.confirmation_id })).error).toBe("USER_HAS_NOT_CONFIRMED");
    await close();
  });
  it("cannot add an allergen, even one mentioned only in chat", async () => {
    const user = await makeUser(db);
    const peanut = await findDish(db, "Bengaluru", "r.is_open and d.allergens @> '[\"peanut\"]'");
    const c = new Chat(user, { models: [scripted([() => ({ tool: "add_to_cart", args: { dish_id: peanut.id } }), () => ({ text: "Added" })])] });
    expect((await c.say("chaat for my cousin, I'm allergic to peanuts")).tools[0].output.error).toBe("ALLERGEN_BLOCKED");
    expect((await c.cart()).items).toEqual([]);
  });
  it("cannot change the cart silently", async () => {
    const dish = await findDish(db, "Bengaluru", "r.is_open and d.price < 400");
    const c = new Chat(await makeUser(db), { models: [scripted([() => ({ tool: "add_to_cart", args: { dish_id: dish.id } }), () => ({ text: "Done." })])] });
    expect((await c.say("a dosa for my cousin")).tools.at(-1)!.name).toBe("preview_order");
  });
});

describe("failover", () => {
  const broken = () => new MockLanguageModelV4({ modelId: `broken-${Math.random()}`, doStream: async () => { throw new Error("429 quota"); } });
  it("uses no model when code understands every word", async () => {
    let calls = 0;
    const counting = () => scripted(Array.from({ length: 9 }, () => () => { calls++; return { text: "from the model" }; }));
    const c = new Chat(await makeUser(db, { diet: "veg" }), { models: [counting()] });
    for (const text of ["whats up", "masala dosa please", "make it two", "yes", "where is my order"]) expect((await c.say(text)).meta.engine).toBe("code");
    expect(calls).toBe(0);
    expect(await c.orders()).toHaveLength(1);
    expect(await c.say("what goes well with rainy weather?")).toMatchObject({ text: "from the model", meta: { engine: "llm" } });
  });
  it("cancels the preview, not an earlier order", async () => {
    const c = new Chat(await makeUser(db, { diet: "veg" }));
    for (const text of ["masala dosa please", "yes", "idli sambar please"]) await c.say(text);
    expect((await c.say("cancel the order")).tools).toEqual([]);
  });
  it("drops a reply with a made-up price or order, and tries again", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const lie = () => ({ text: "Idli Sambar is \u20b9145. Want it?" });
    const a = await new Chat(await makeUser(db, { diet: "veg" }), { models: [scripted([lie, () => ({ tool: "search_restaurants", args: { query: "idli" } }), () => ({ text: "Found some idli for you." })])] }).say("any idli near me");
    expect(a).toMatchObject({ text: "Found some idli for you.", meta: { engine: "llm" } });
    const b = await new Chat(await makeUser(db, { diet: "veg" }), { models: [scripted([lie, lie])] }).say("any idli near me");
    expect(b.text).not.toContain("145");
    expect(b.meta.engine).toBe("rules");
    const c = new Chat(await makeUser(db, { diet: "veg" }), { models: [scripted([() => ({ text: "Your order has been placed!" }), () => ({ text: "I have ordered it." })])] });
    expect((await c.say("masala dosa now")).text).not.toMatch(/has been placed|have ordered/);
    expect(await c.orders()).toHaveLength(0);
  });
  it("streams sentence by sentence and stops before a made-up price", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const c = new Chat(await makeUser(db), { models: [scripted([() => ({ text: "Soup is lovely in the rain. It costs Rs. 999 only. Buy it." })])] });
    const { text } = await c.say("what goes well with rainy weather?");
    expect(text).toMatch(/^Soup is lovely in the rain\. You could have .+ from .+Which one\?$/); // real dishes, not an empty promise
    expect(text).not.toContain("999");
  });
  it("changes one dish and adds another in one message", async () => {
    const c = new Chat(await makeUser(db, { diet: "veg" }));
    await c.say("masala dosa please");
    await c.say("make it two and add an idli");
    expect((await c.cart()).items.map((i) => i.quantity)).toEqual([2, 1]);
  });
  it("uses the next model, then the backup engine", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const a = await new Chat(await makeUser(db), { models: [broken(), scripted([() => ({ text: "hello" })])] }).say("what goes well with rainy weather");
    expect(a).toMatchObject({ text: "hello", meta: { engine: "llm" } });
    const b = await new Chat(await makeUser(db), { models: [broken(), broken()] }).say("masala dosa for my cousin");
    expect(b.meta.engine).toBe("rules");
    expect(b.tools.at(-1)!.name).toBe("preview_order");
  });
});

describe("messy messages", () => {
  const start = async () => new Chat(await makeUser(db, { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 5000 }));
  it("an allergy named mid-chat never orders more", async () => {
    const c = await start();
    await c.say("dosa");
    const before = await c.cart();
    expect((await c.say("i am allergic to dairy")).text).toContain("Noted");
    expect((await c.cart()).items).toEqual(before.items);
  });
  it.each(["i dont want dosa", "I don't want dosa", "anything but south indian", "0 dosa", "add 100 dosas", "what's in my cart", "order dinner for tomorrow"])("adds nothing for %j", async (m) => {
    const c = await start();
    const { text } = await c.say(m);
    expect((await c.cart()).items).toEqual([]);
    expect(text).not.toMatch(/validation|dosa \(/i);
  });
  it("reads quantities written in other ways", async () => {
    const c = await start();
    await c.say("paneer butter masala x3");
    expect((await c.cart()).items[0].quantity).toBe(3);
    const two = await start();
    await two.say("2 dosa 1 idli");
    expect((await two.cart()).items.map((i) => i.quantity).sort()).toEqual([1, 2]);
  });
  it("orders the last order again", async () => {
    const c = await start();
    await c.say("masala dosa"); await c.say("yes");
    expect((await c.say("repeat last order")).text).toContain("Same as last time");
  });
});

describe("answers these without a model", () => {
  it("because the reply is fixed or fully understood", async () => {
    const { buildVocabulary, understoodFully } = await import("../src/agent/intent");
    const v = buildVocabulary(["Masala Dosa", "South Indian"]);
    for (const m of ["cheapest dish", "add 100 dosas", "order me dinner for tomorrow 8pm", "I don't want dosa", "anything but south indian", "repeat last order"]) expect(understoodFully(m, v), m).toBe(true);
    for (const m of ["i dont want onion in it", "masala dosa without onion", "tell me a joke"]) expect(understoodFully(m, v), m).toBe(false);
  });
});
