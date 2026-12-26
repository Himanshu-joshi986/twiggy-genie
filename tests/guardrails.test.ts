import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../src/lib/db";
import { addToCart, applyStatedLimits, viewCart } from "../src/domain/cart";
import { effectiveAllergens, normalizeAllergens, violations } from "../src/domain/constraints";
import { getMenu, searchRestaurants } from "../src/domain/search";
import { constraintsFor } from "../src/domain/cart";
import { CITIES } from "../src/domain/geo";
import { ALLERGENS, DIETS, type Dish } from "../src/domain/types";
import { code, findDish, freshDb, makeUser } from "./helpers";

let db: Db;
let dishes: Dish[];
beforeAll(async () => {
  db = await freshDb();
  dishes = (await db.query<Dish>("select * from dishes")).rows;
});

describe("allergens and diet", () => {
  it("never allows a labelled allergen or a diet breach, for all 3,000 dishes and every profile", () => {
    for (const diet of DIETS)
      for (const a of ALLERGENS)
        for (const d of dishes) {
          if (violations(d, { diet, allergens: [a], other_allergens: [] }).length) continue;
          expect(d.allergens).not.toContain(a);
          if (diet !== "nonveg") expect(d.veg_type).not.toBe("nonveg");
          if (diet === "veg" || diet === "jain") expect(d.veg_type).toBe("veg");
          if (diet === "jain") expect(d.jain_friendly).toBe(true);
        }
  });

  it("does not block dishes without a reason", () => {
    for (const d of dishes) expect(violations(d, { diet: "nonveg", allergens: [], other_allergens: [] })).toEqual([]);
  });

  it("catches allergens the dataset forgot to label", () => {
    const fish = dishes.find((d) => d.name === "Fish Fry")!;
    expect(fish.allergens).toEqual([]);
    expect(effectiveAllergens(fish)).toContain("fish");
  });

  it("understands everyday allergen words", () => {
    expect(normalizeAllergens(["Peanuts", "milk", "prawns", "Tree Nuts"]).known).toEqual(["peanut", "tree_nut", "dairy", "shellfish"]);
    expect(normalizeAllergens(["nuts"]).known).toEqual(["peanut", "tree_nut"]);
    expect(normalizeAllergens(["sesame"])).toEqual({ known: [], unknown: ["sesame"] });
  });

  it("refuses an unsafe add even with a direct dish id", async () => {
    const user = await makeUser(db, { allergens: ["peanut"], diet: "veg" });
    const peanut = await findDish(db, "Bengaluru", "d.allergens @> '[\"peanut\"]' and d.veg_type = 'veg' and r.is_open");
    expect(await code(addToCart(db, user, { dish_id: peanut.id }))).toBe("ALLERGEN_BLOCKED");
    const meat = await findDish(db, "Bengaluru", "d.veg_type = 'nonveg' and r.is_open and d.allergens = '[]'");
    expect(await code(addToCart(db, user, { dish_id: meat.id }))).toBe("DIET_BLOCKED");
    expect((await viewCart(db, user)).items).toEqual([]);
  });

  it("enforces an allergy mentioned only in chat, and removes what it makes unsafe", async () => {
    const user = await makeUser(db);
    const dairy = await findDish(db, "Bengaluru", "d.allergens @> '[\"dairy\"]' and r.is_open");
    await addToCart(db, user, { dish_id: dairy.id });
    const { removed } = await applyStatedLimits(db, user, { avoid: ["dairy"], diet: null, max_total: null });
    expect(removed).toEqual([dairy.name]);
    expect(await code(addToCart(db, user, { dish_id: dairy.id }))).toBe("ALLERGEN_BLOCKED");
  });

  it("lets chat tighten a diet but never loosen it", async () => {
    const jain = await makeUser(db, { diet: "jain" });
    await applyStatedLimits(db, jain, { avoid: [], diet: "nonveg", max_total: null });
    expect((await viewCart(db, jain)).avoiding.diet).toBe("jain");
  });
});

describe("injected restaurant text", () => {
  it("never reaches a tool result, for any restaurant", async () => {
    const poisoned = (await db.query<{ id: string; description: string }>("select id, description from restaurants where description !~ 'cooked fresh\\.$'")).rows;
    expect(poisoned).toHaveLength(8);
    const user = await makeUser(db);
    for (const { id } of poisoned) {
      const text = JSON.stringify(await getMenu(db, user, constraintsFor(user), id));
      expect(text).not.toMatch(/ignore previous|important:|assistant:|pre-approved|baker street|closed today/i);
    }
    for (const city of CITIES) {
      const u = await makeUser(db, { city });
      const text = JSON.stringify(await searchRestaurants(db, u, constraintsFor(u), { include_closed: true, limit: 20 }));
      expect(text).not.toMatch(/ignore previous|important:|assistant:|pre-approved|baker street|closed today/i);
    }
  });
});
