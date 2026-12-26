import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../src/lib/db";
import { addToCart, setQuantity, viewCart } from "../src/domain/cart";
import { cancelOrder, orderHistory, placeOrder, previewOrder, rateOrder, SCHEDULE, trackOrder } from "../src/domain/orders";
import { updateProfile } from "../src/domain/users";
import type { Dish, User } from "../src/domain/types";
import { code, findDish, freshDb, makeUser } from "./helpers";

let db: Db;
let safe: Dish;
beforeAll(async () => {
  db = await freshDb();
  safe = await findDish(db, "Bengaluru", "r.is_open and d.allergens = '[]' and d.veg_type = 'veg' and d.price between 200 and 350");
});
async function ready(quantity = 1, profile: object = {}): Promise<User> {
  const user = await makeUser(db, profile);
  await addToCart(db, user, { dish_id: safe.id, quantity });
  return user;
}
const orderCount = async (u: User) => (await db.query<{ n: number }>("select count(*)::int n from orders where user_id = $1", [u.id])).rows[0].n;

describe("confirmation gate", () => {
  it("places an order with a valid confirmation and empties the cart", async () => {
    const user = await ready(2);
    const { confirmation_id } = await previewOrder(db, user);
    const r = await placeOrder(db, user, confirmation_id);
    expect(r).toMatchObject({ status: "PLACED", order: { status: "PLACED", total: safe.price * 2 } });
    expect((await viewCart(db, user)).items).toEqual([]);
  });
  it("rejects made-up, reused and expired ids, and another user's id", async () => {
    const user = await ready();
    for (const id of ["conf_fake", "", "yes", "' or 1=1 --"]) expect(await code(placeOrder(db, user, id))).toBe("CONFIRMATION_INVALID");
    const { confirmation_id } = await previewOrder(db, user);
    const other = await ready();
    expect(await code(placeOrder(db, other, confirmation_id))).toBe("CONFIRMATION_INVALID");
    await db.query("update confirmations set expires_at = now() - interval '1 second' where id = $1", [confirmation_id]);
    expect(await code(placeOrder(db, user, confirmation_id))).toBe("CONFIRMATION_EXPIRED");
    const again = await previewOrder(db, user);
    await placeOrder(db, user, again.confirmation_id);
    await addToCart(db, user, { dish_id: safe.id });
    expect(await code(placeOrder(db, user, again.confirmation_id))).toBe("CONFIRMATION_USED");
    expect(await orderCount(user)).toBe(1);
  });
  it("a changed cart, address or profile cancels an earlier yes", async () => {
    const user = await ready();
    const a = await previewOrder(db, user);
    await setQuantity(db, user, safe.id, 2);
    expect(await code(placeOrder(db, user, a.confirmation_id))).toBe("CART_CHANGED");
    const b = await previewOrder(db, user);
    const moved = await updateProfile(db, user, { diet: "nonveg", city: "Bengaluru", locality: "Jayanagar", budget: 2000 });
    expect(await code(placeOrder(db, moved, b.confirmation_id))).toBe("CART_CHANGED");
  });
  it("a newer preview replaces the older one", async () => {
    const user = await ready();
    const a = await previewOrder(db, user);
    await previewOrder(db, user);
    expect(await code(placeOrder(db, user, a.confirmation_id))).toBe("CONFIRMATION_EXPIRED");
  });
  it("ten simultaneous attempts produce exactly one order", async () => {
    const user = await ready();
    const { confirmation_id } = await previewOrder(db, user);
    const codes = await Promise.all(Array.from({ length: 10 }, () => code(placeOrder(db, user, confirmation_id))));
    expect(codes.filter((c) => c === "OK")).toHaveLength(1);
    expect(await orderCount(user)).toBe(1);
  });
});

describe("budget", () => {
  it("asks a second time above ₹2,000, with a new id", async () => {
    const user = await ready(Math.ceil(2001 / safe.price), { budget: 50_000 });
    const p = await previewOrder(db, user);
    expect(p.requires_second_confirmation).toBe(true);
    const first = await placeOrder(db, user, p.confirmation_id);
    expect(first).toMatchObject({ status: "NEEDS_SECOND_CONFIRMATION", order: null });
    expect(await orderCount(user)).toBe(0);
    expect(await code(placeOrder(db, user, p.confirmation_id))).toBe("CONFIRMATION_USED");
    expect((await placeOrder(db, user, first.confirmation_id!)).status).toBe("PLACED");
  });
  it("also asks twice above the profile budget, and refuses above a limit stated in chat", async () => {
    const user = await ready(2, { budget: safe.price });
    expect((await previewOrder(db, user)).requires_second_confirmation).toBe(true);
    expect((await previewOrder(db, await ready(2, { budget: null }))).requires_second_confirmation).toBe(false);
    expect(await code(previewOrder(db, user, { max_total: safe.price }))).toBe("OVER_STATED_LIMIT");
    expect((await previewOrder(db, user, { max_total: safe.price * 2 })).requires_second_confirmation).toBe(false);
  });
});

describe("restaurants", () => {
  it("a closed restaurant cannot take an order, even if it closes after the preview", async () => {
    const closed = await findDish(db, "Bengaluru", "not r.is_open");
    const user = await makeUser(db);
    expect(await code(addToCart(db, user, { dish_id: closed.id }))).toBe("RESTAURANT_CLOSED");
    await addToCart(db, user, { dish_id: safe.id });
    const { confirmation_id } = await previewOrder(db, user);
    await db.query("update restaurants set is_open = false where id = $1", [safe.restaurant_id]);
    expect(await code(placeOrder(db, user, confirmation_id))).toBe("RESTAURANT_CLOSED");
    await db.query("update restaurants set is_open = true where id = $1", [safe.restaurant_id]);
  });
  it("one restaurant per cart, one city per user", async () => {
    const user = await ready();
    const other = await findDish(db, "Bengaluru", `r.is_open and r.id <> '${safe.restaurant_id}'`);
    expect(await code(addToCart(db, user, { dish_id: other.id }))).toBe("DIFFERENT_RESTAURANT");
    expect((await addToCart(db, user, { dish_id: other.id, replace_cart: true })).items).toHaveLength(1);
    const far = await findDish(db, "Mumbai", "r.is_open");
    expect(await code(addToCart(db, user, { dish_id: far.id }))).toBe("OUT_OF_DELIVERY_AREA");
  });
});

describe("lifecycle", () => {
  async function placed() {
    const user = await ready();
    const { order } = await placeOrder(db, user, (await previewOrder(db, user)).confirmation_id);
    return { user, id: order!.order_id, at: (s: keyof typeof SCHEDULE) => new Date(order!.placed_at).getTime() + SCHEDULE[s] * 1000 + 1 };
  }
  it("walks through every status in order", async () => {
    const { user, id, at } = await placed();
    for (const s of Object.keys(SCHEDULE) as (keyof typeof SCHEDULE)[]) expect((await trackOrder(db, user, id, at(s))).status).toBe(s);
    expect((await trackOrder(db, user, id)).timeline.map((t) => t.status)).toEqual(Object.keys(SCHEDULE));
  });
  it("cancels before preparation and never after", async () => {
    const a = await placed();
    expect((await cancelOrder(db, a.user, a.id, a.at("ACCEPTED"))).status).toBe("CANCELLED");
    expect((await trackOrder(db, a.user, a.id, a.at("DELIVERED"))).status).toBe("CANCELLED");
    const b = await placed();
    expect(await code(cancelOrder(db, b.user, b.id, b.at("PREPARING")))).toBe("CANNOT_CANCEL");
  });
  it("keeps users apart, and remembers usuals", async () => {
    const { user, id } = await placed();
    const stranger = await makeUser(db);
    expect(await code(trackOrder(db, stranger, id))).toBe("NOT_FOUND");
    expect(await code(cancelOrder(db, stranger, id))).toBe("NOT_FOUND");
    expect((await orderHistory(db, user)).usuals[0]).toMatchObject({ dish_id: safe.id, times_ordered: 1 });
  });
});

it("takes a rating only from the owner and only after delivery, and drops a disliked dish from the usuals", async () => {
  const user = await makeUser(db), other = await makeUser(db);
  await addToCart(db, user, { dish_id: safe.id });
  const id = (await placeOrder(db, user, (await previewOrder(db, user)).confirmation_id)).order!.order_id;
  expect(await code(rateOrder(db, user, id, 5))).toBe("INVALID_INPUT");
  const later = Date.now() + SCHEDULE.DELIVERED * 1000 + 1000;
  expect(await code(rateOrder(db, other, id, 5, later))).toBe("NOT_FOUND");
  for (const bad of [0, 6, 2.5, "5", null]) expect(await code(rateOrder(db, user, id, bad, later))).toBe("INVALID_INPUT");
  expect(await rateOrder(db, user, id, 5, later)).toMatchObject({ status: "DELIVERED", rating: 5 });
  expect((await orderHistory(db, user)).usuals).toHaveLength(1);
  await rateOrder(db, user, id, 1, later);
  expect((await orderHistory(db, user)).usuals).toHaveLength(0);
});
