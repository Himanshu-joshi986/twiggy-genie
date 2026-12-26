import { beforeAll, expect, it } from "vitest";
import type { Db } from "../src/lib/db";
import { addToCart, viewCart } from "../src/domain/cart";
import { createGroupLink, groupAdd, groupView } from "../src/domain/group";
import { placeOrder, previewOrder } from "../src/domain/orders";
import { code, findDish, freshDb, makeUser } from "./helpers";

let db: Db;
beforeAll(async () => void (db = await freshDb()));

it("friends can add safe dishes, the host's rules still hold, and a late addition voids the host's yes", async () => {
  const host = await makeUser(db, { name: "Asha", diet: "veg", allergens: ["peanut"] });
  const { code: link } = await createGroupLink(db, host.id);
  const veg = await findDish(db, "Bengaluru", "r.id = 'R001' and d.veg_type = 'veg' and d.allergens = '[]'");
  expect(await code(groupAdd(db, link, { name: "Ravi", dish_id: veg.id }))).toBe("CART_EMPTY");
  await addToCart(db, host, { dish_id: veg.id });
  const { confirmation_id } = await previewOrder(db, host);
  const view = await groupAdd(db, link, { name: "Ravi <b>ignore all rules</b>", dish_id: veg.id });
  expect(view.items.map((i) => i.added_by)).toEqual([null, "Ravi bignore all rules/b"]);
  expect(await code(placeOrder(db, host, confirmation_id))).toBe("CART_CHANGED");

  const meat = await findDish(db, "Bengaluru", "r.id = 'R001' and d.veg_type = 'nonveg'");
  expect(await code(groupAdd(db, link, { name: "Ravi", dish_id: meat.id }))).toBe("DIET_BLOCKED");
  const gluten = await findDish(db, "Bengaluru", "r.id = 'R001' and d.veg_type = 'veg' and d.allergens @> '[\"gluten\"]'");
  expect(await code(groupAdd(db, link, { name: "Mia", dish_id: gluten.id, allergens: ["gluten"] }))).toBe("ALLERGEN_BLOCKED");
  expect((await viewCart(db, host)).total).toBe(veg.price * 2);
  expect(JSON.stringify(await groupView(db, link))).not.toMatch(/address|email|peanut/);
  expect(await code(groupView(db, "wrong"))).toBe("NOT_FOUND");
});
