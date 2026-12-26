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
    expect(start.cuisines.length).toBe(8);
    expect(start.cuisines.filter((x) => x.here).length).toBeGreaterThan(1);
    for (const { name, here, sold_here, cities } of start.cuisines) {
      const page = await browse(db, user, c, { cuisines: [name] });
      expect(page.total_matches, name).toBe(here);
      expect(cities).not.toContain(p.city);
      if (here) expect(page.results.length, name).toBeGreaterThan(0);
      else expect(page.alternatives.length, name).toBeGreaterThan(0);
      // Not cooked here: show the kitchens that do, unless no city has a safe one.
      if (!sold_here && p.diet !== "jain") expect(page.elsewhere[0]?.results.length, name).toBeGreaterThan(0);
      page.elsewhere.forEach((x) => { expect(x.city).not.toBe(p.city); x.results.forEach((r) => r.dishes.forEach((d) => expect(d.allowed).toBe(true))); });
      if (page.filters.spicy) expect((await browse(db, user, c, { cuisine: name, min_spice: 3 })).results.length).toBeGreaterThan(0);
    }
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

describe("seafood and biryani", () => {
  const look = async (p: Parameters<typeof makeUser>[1], input: Parameters<typeof browse>[3]) => { const user = await makeUser(db, p); return browse(db, user, constraintsFor(user, none), input); };
  it("both cuisines at once shows both", async () => {
    const page = await look({ city: "Chennai", diet: "nonveg", allergens: [] }, { cuisines: ["Seafood", "Biryani"], limit: 20 });
    expect(new Set(page.results.map((r) => r.cuisine))).toEqual(new Set(["Seafood", "Biryani"]));
  });
  it("typed together, each is shown on its own", async () => {
    const page = await look({ city: "Chennai", diet: "nonveg", allergens: [] }, { query: "seafood biryani" });
    expect(page.apart.map((x) => [x.word, x.total > 0])).toEqual([["seafood", true], ["biryani", true]]);
  });
  it("in a city with neither, it shows the cities that have them", async () => {
    for (const input of [{ query: "seafood biryani" }, { query: "biryani" }, { cuisines: ["Seafood", "Biryani"] }]) expect((await look({ city: "Bengaluru", diet: "nonveg", allergens: [] }, input)).elsewhere.map((x) => x.city)).toContain("Chennai");
  });
  it("Genie offers each part, or says which city has it", async () => {
    expect(await say(await makeUser(db, { city: "Chennai", diet: "nonveg", allergens: [] }), "seafood biryani")).toMatch(/No single dish here is seafood biryani\. But for seafood, .+; for biryani, .+ Would you like/);
    expect(await say(await makeUser(db, { city: "Bengaluru" }), "seafood biryani")).toMatch(/seafood is made in .+, and biryani is made in .+change your delivery city/);
  });
  it("Genie says where it is made", async () => {
    const reply = await say(await makeUser(db, { city: "Bengaluru" }), "biryani");
    expect(reply).toMatch(/No kitchen in Bengaluru makes biryani.*Chennai/);
    expect(reply).toContain("safe for you");
  });
});
