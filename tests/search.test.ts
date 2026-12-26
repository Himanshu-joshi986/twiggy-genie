import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../src/lib/db";
import { constraintsFor } from "../src/domain/cart";
import { searchRestaurants, type SearchInput } from "../src/domain/search";
import { travelMinutes } from "../src/domain/geo";
import type { Restaurant } from "../src/domain/types";
import { code, freshDb, makeUser } from "./helpers";

let db: Db;
beforeAll(async () => void (db = await freshDb()));
async function search(profile: object, input: SearchInput) {
  const user = await makeUser(db, profile);
  const out = await searchRestaurants(db, user, constraintsFor(user), input);
  return { user, out, dishes: out.results.flatMap((r) => r.dishes) };
}

describe("search", () => {
  it("applies every filter together", async () => {
    const { user, out, dishes } = await search({ diet: "veg", allergens: ["peanut"] }, { min_spice: 3, max_price: 300, max_eta_minutes: 30, limit: 20 });
    expect(dishes.length).toBeGreaterThan(0);
    const rs = new Map((await db.query<Restaurant>("select * from restaurants")).rows.map((r) => [r.id, r]));
    for (const r of out.results) {
      expect(r).toMatchObject({ city: "Bengaluru", is_open: true });
      for (const d of r.dishes) {
        expect(d.price).toBeLessThanOrEqual(300);
        expect(d.spice_level).toBeGreaterThanOrEqual(3);
        expect(d.eta_minutes).toBe(d.prep_minutes + travelMinutes(rs.get(r.restaurant_id)!, user));
        expect(d.eta_minutes).toBeLessThanOrEqual(30);
        expect(d.allowed).toBe(true);
      }
    }
  });
  it("matches a partial dish name", async () => {
    const { dishes } = await search({ city: "Mumbai" }, { query: "chicken biryani" });
    expect(dishes.length).toBeGreaterThan(0);
    expect(dishes.every((d) => /chicken biryani/i.test(d.name))).toBe(true);
  });
  it("does not pass off a dish because the restaurant's name matches", async () => {
    const { out } = await search({ city: "Bengaluru", diet: "veg" }, { query: "biryani", limit: 20 });
    expect(out.results).toEqual([]);
    const all = await search({ city: "Hyderabad" }, { query: "biryani", limit: 20 });
    expect(all.dishes.length).toBeGreaterThan(0);
    expect(all.dishes.every((d) => /biryani/i.test(d.name))).toBe(true);
  });
  it("treats a mood as no dish at all", async () => {
    expect((await search({ city: "Bengaluru" }, { query: "comfort food" })).out.total_matches).toBeGreaterThan(100);
  });
  it("still finds a restaurant by its name", async () => {
    const { out } = await search({ city: "Bengaluru" }, { query: "Biryani Express 31" });
    expect(out.results.map((r) => r.name)).toEqual(["Biryani Express 31"]);
  });
  it.each([["chiken biriyani", /chicken biryani/i], ["kadai panner", /kadai paneer/i], ["noodels", /noodles/i]])("reads a typo: %s", async (query, want) => {
    const { out, dishes } = await search({ city: /kadai/.test(query) ? "Bengaluru" : "Mumbai" }, { query, limit: 20 });
    expect(dishes.length).toBeGreaterThan(0);
    expect(dishes.every((d) => want.test(d.name))).toBe(true);
    expect(out.note).toMatch(/^Read "/);
  });
  it("says so when a dish is not sold in the city, instead of passing off a substitute", async () => {
    const { out } = await search({ city: "Pune", diet: "veg" }, { query: "paneer biryani" });
    expect(out.results).toEqual([]);
    expect(out.alternatives.length).toBeGreaterThan(0);
    expect(out.alternatives_relaxed).toContain("dish");
  });
  it("explains an allergy block and offers something similar", async () => {
    const { out } = await search({ city: "Chennai", allergens: ["shellfish"] }, { query: "prawn curry" });
    expect(out.results).toEqual([]);
    expect(out.blocked_for_user.reasons).toContain("contains shellfish");
    expect(out.alternatives.flatMap((r) => r.dishes).every((d) => d.allowed)).toBe(true);
  });
  it("finds every safe option or none: soy-free vegetarian Chinese does not exist", async () => {
    const { out } = await search({ diet: "veg", allergens: ["soy"], city: "Pune" }, { cuisine: "chinese" });
    expect(out.total_matches).toBe(0);
    expect(out.blocked_for_user.count).toBeGreaterThan(0);
  });
  it("hides closed restaurants unless asked", async () => {
    const { out } = await search({}, { limit: 20 });
    expect(out.results.every((r) => r.is_open)).toBe(true);
    const all = await search({}, { limit: 20, include_closed: true });
    expect(all.out.results.some((r) => !r.is_open)).toBe(true);
  });
  it("treats 'chinese food' as a cuisine and rejects an unknown one", async () => {
    const { out } = await search({ city: "Pune" }, { query: "Chinese food" });
    expect(out.results.every((r) => r.cuisine === "Chinese")).toBe(true);
    const user = await makeUser(db);
    expect(await code(searchRestaurants(db, user, constraintsFor(user), { cuisine: "Klingon" }))).toBe("INVALID_INPUT");
  });
});
