import { beforeAll, describe, expect, it } from "vitest";
import { readUIMessageStream, type UIMessageChunk } from "ai";
import { runGenie, textOf, type GenieMessage } from "../src/agent/genie";
import { buildVocabulary, understoodFully } from "../src/agent/intent";
import { browse, ideas } from "../src/domain/browse";
import { constraintsFor, viewCart } from "../src/domain/cart";
import { CITIES } from "../src/domain/geo";
import type { Db } from "../src/lib/db";
import type { User } from "../src/domain/types";
import { freshDb, makeUser } from "./helpers";

let db: Db;
beforeAll(async () => void (db = await freshDb()));
const none = { user_id: "", restaurant_id: null, avoid: [], diet_override: null, max_total: null };
async function say(user: User, text: string) {
  let reply: GenieMessage | undefined;
  const messages: GenieMessage[] = [{ id: "u", role: "user", parts: [{ type: "text", text }] }];
  for await (const m of readUIMessageStream<GenieMessage>({ stream: runGenie(db, user, messages, { engine: "rules" }) as ReadableStream<UIMessageChunk<never>> })) reply = m as GenieMessage;
  return textOf(reply!);
}
const PEOPLE = CITIES.flatMap((city) => [{ city, diet: "veg", allergens: ["peanut"] }, { city, diet: "jain", allergens: ["gluten"] }, { city, diet: "nonveg", allergens: ["shellfish"] }]);

describe.each(PEOPLE)("nothing on offer leads to an empty page: $city, $diet", (p) => {
  it("cuisines and filters in Browse", async () => {
    const user = await makeUser(db, p), c = constraintsFor(user, none);
    const start = await browse(db, user, c, {});
    expect(start.cuisines.length).toBeGreaterThan(1);
    for (const { name } of start.cuisines) {
      const page = await browse(db, user, c, { cuisine: name });
      expect(page.results.length, name).toBeGreaterThan(0);
      if (page.filters.spicy) expect((await browse(db, user, c, { cuisine: name, min_spice: 3 })).results.length).toBeGreaterThan(0);
    }
    for (const x of start.not_here) expect(x.cities).not.toContain(p.city);
  });
  it("suggestions in the chat, at every hour", async () => {
    const user = await makeUser(db, p), c = constraintsFor(user, none);
    const all = new Set<string>();
    for (const hour of [2, 8, 13, 17, 21]) {
      const list = await ideas(db, user, c, hour, false);
      expect(list.length).toBe(4);
      list.forEach((i) => all.add(i.text));
    }
    const vocab = buildVocabulary((await db.query<{ n: string }>("select distinct name n from dishes union select name from restaurants union select distinct cuisine from restaurants")).rows.map((r) => r.n));
    for (const text of all) {
      expect(understoodFully(text, vocab), `${text} needs no model`).toBe(true);
      const fresh = await makeUser(db, p);
      const reply = await say(fresh, text);
      expect((await viewCart(db, fresh)).items.length, `${text} -> ${reply}`).toBeGreaterThan(0);
    }
  });
});
it("Genie offers dessert only where there is one", async () => {
  expect(await say(await makeUser(db, { city: "Pune" }), "something nice")).toContain("a dessert");
  expect(await say(await makeUser(db, { city: "Chennai" }), "something nice")).toContain("a biryani");
});
