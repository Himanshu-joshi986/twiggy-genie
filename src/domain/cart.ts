import type { Db, Queryable } from "../lib/db";
import { effectiveAllergens, normalizeAllergens, plainLabel, stricterDiet, violations } from "./constraints";
import { DomainError } from "./errors";
import { travelMinutes } from "./geo";
import { ALLERGENS, type Constraints, type Diet, type Dish, type Restaurant, type User } from "./types";

export const MAX_QUANTITY = 50;

interface CartRow { user_id: string; restaurant_id: string | null; avoid: string[]; diet_override: Diet | null; max_total: number | null }
export interface CartLine { dish: Dish; quantity: number; added_by: string }
export interface Cart { row: CartRow; restaurant: Restaurant | null; lines: CartLine[]; total: number; eta: number }

/** Take the row lock first, so two requests for one user cannot interleave. */
export async function lockCart(q: Queryable, userId: string): Promise<CartRow> {
  await q.query("insert into carts(user_id) values ($1) on conflict do nothing", [userId]);
  return (await q.query<CartRow>("select * from carts where user_id = $1 for update", [userId])).rows[0];
}

export async function loadCart(q: Queryable, user: User): Promise<Cart> {
  const row = (await q.query<CartRow>("select * from carts where user_id = $1", [user.id])).rows[0] ?? {
    user_id: user.id, restaurant_id: null, avoid: [], diet_override: null, max_total: null,
  };
  const items = (await q.query<Dish & { quantity: number; added_by: string }>(
    "select d.*, i.quantity, i.added_by from cart_items i join dishes d on d.id = i.dish_id where i.user_id = $1 order by i.created_at, d.id, i.added_by", [user.id])).rows;
  const restaurant = row.restaurant_id
    ? (await q.query<Restaurant>("select * from restaurants where id = $1", [row.restaurant_id])).rows[0]
    : null;
  const lines = items.map(({ quantity, added_by, ...dish }) => ({ dish: dish as Dish, quantity, added_by }));
  return {
    row, restaurant, lines,
    total: lines.reduce((s, l) => s + l.quantity * l.dish.price, 0),
    eta: restaurant && lines.length ? Math.max(...lines.map((l) => l.dish.prep_minutes)) + travelMinutes(restaurant, user) : 0,
  };
}

/** Profile plus whatever the user has said since. Chat can add restrictions, never remove them. */
export function constraintsFor(user: User, row?: Pick<CartRow, "avoid" | "diet_override"> | null, extra: string[] = []): Constraints {
  const more = normalizeAllergens([...(row?.avoid ?? []), ...extra]);
  const set = new Set([...user.allergens, ...more.known]);
  return {
    diet: stricterDiet(user.diet, row?.diet_override),
    allergens: ALLERGENS.filter((a) => set.has(a)),
    other_allergens: [...new Set([...user.other_allergens, ...more.unknown])],
  };
}

export function cartView(cart: Cart, user: User) {
  const c = constraintsFor(user, cart.row);
  const warnings: string[] = [];
  if (cart.restaurant && !cart.restaurant.is_open) warnings.push(`${plainLabel(cart.restaurant.name)} is closed and cannot take this order.`);
  if (cart.row.max_total !== null && cart.total > cart.row.max_total) warnings.push(`Total is above the ₹${cart.row.max_total} limit set for this order.`);
  else if (user.budget !== null && cart.total > user.budget) warnings.push(`Total is above the usual budget of ₹${user.budget}.`);
  if (c.other_allergens.length) warnings.push(`Dish data has no labels for: ${c.other_allergens.join(", ")}. This cannot be verified.`);
  return {
    restaurant: cart.restaurant && cart.lines.length
      ? { restaurant_id: cart.restaurant.id, name: plainLabel(cart.restaurant.name), is_open: cart.restaurant.is_open } : null,
    items: cart.lines.map((l) => ({
      dish_id: l.dish.id, name: plainLabel(l.dish.name), quantity: l.quantity, unit_price: l.dish.price, line_total: l.quantity * l.dish.price,
      spice_level: l.dish.spice_level, veg_type: l.dish.veg_type, allergens: effectiveAllergens(l.dish) as string[], added_by: l.added_by || null,
    })),
    total: cart.total,
    eta_minutes: cart.eta,
    max_total: cart.row.max_total,
    avoiding: { diet: c.diet as string, allergens: [...c.allergens, ...c.other_allergens] as string[] },
    warnings,
  };
}

export const viewCart = async (db: Db, user: User) => cartView(await loadCart(db, user), user);

export function assertAllowed(dish: Dish, c: Constraints) {
  const v = violations(dish, c);
  if (!v.length) return;
  throw new DomainError(v[0].code, `${plainLabel(dish.name)} was not added: ${v.map((x) => x.reason).join("; ")}. This rule cannot be overridden from chat. Suggest a dish marked allowed.`,
    { dish_id: dish.id, reasons: v.map((x) => x.reason) });
}

async function getDish(q: Queryable, id: string) {
  const dish = (await q.query<Dish>("select * from dishes where id = $1", [id.trim().toUpperCase()])).rows[0];
  if (!dish) throw new DomainError("NOT_FOUND", `There is no dish with id ${plainLabel(id)}. Use a dish_id returned by search_restaurants or get_menu.`);
  return dish;
}

export interface AddInput { dish_id: string; quantity?: number; replace_cart?: boolean; avoid_allergens?: string[]; added_by?: string; also_check?: Constraints }

export async function addToCart(db: Db, user: User, input: AddInput) {
  const quantity = input.quantity ?? 1;
  const addedBy = plainLabel(input.added_by ?? "", 24);
  return db.tx(async (q) => {
    const row = await lockCart(q, user.id);
    const dish = await getDish(q, input.dish_id);

    // Safety first: a blocked dish is reported as blocked whatever else is wrong with the request.
    const c = constraintsFor(user, row, input.avoid_allergens);
    assertAllowed(dish, c);
    if (input.also_check) assertAllowed(dish, input.also_check);

    const restaurant = (await q.query<Restaurant>("select * from restaurants where id = $1", [dish.restaurant_id])).rows[0];
    if (!restaurant.is_open) throw new DomainError("RESTAURANT_CLOSED", `${plainLabel(restaurant.name)} is closed and is not taking orders.`);
    if (restaurant.city !== user.city) throw new DomainError("OUT_OF_DELIVERY_AREA", `${plainLabel(restaurant.name)} is in ${restaurant.city}, but the delivery address is in ${user.city}.`);

    if (row.restaurant_id && row.restaurant_id !== restaurant.id) {
      const busy = (await q.query("select 1 from cart_items where user_id = $1 limit 1", [user.id])).rows.length > 0;
      if (busy && !input.replace_cart)
        throw new DomainError("DIFFERENT_RESTAURANT", "The cart has dishes from another restaurant, and one order can only come from one. Ask the user, then retry with replace_cart: true.");
      await q.query("delete from cart_items where user_id = $1", [user.id]);
    }

    if (input.avoid_allergens?.length) {
      const extra = normalizeAllergens([...row.avoid, ...input.avoid_allergens]);
      await q.query("update carts set avoid = $2::jsonb where user_id = $1", [user.id, JSON.stringify([...extra.known, ...extra.unknown])]);
      await dropDisallowed(q, user);
    }
    const existing = (await q.query<{ quantity: number }>("select quantity from cart_items where user_id = $1 and dish_id = $2 and added_by = $3", [user.id, dish.id, addedBy])).rows[0];
    if ((existing?.quantity ?? 0) + quantity > MAX_QUANTITY) throw new DomainError("INVALID_INPUT", `At most ${MAX_QUANTITY} of one dish per order.`);
    await q.query(
      `insert into cart_items(user_id, dish_id, added_by, quantity) values ($1, $2, $3, $4)
       on conflict (user_id, dish_id, added_by) do update set quantity = cart_items.quantity + excluded.quantity`,
      [user.id, dish.id, addedBy, quantity]);
    await q.query("update carts set restaurant_id = $2, updated_at = now() where user_id = $1", [user.id, restaurant.id]);
    return cartView(await loadCart(q, user), user);
  });
}

/** Set an exact quantity for a dish already in the cart; 0 removes it. "Make it two" lands here. */
export async function setQuantity(db: Db, user: User, dishId: string, quantity: number, addedBy?: string) {
  dishId = dishId.trim().toUpperCase();
  return db.tx(async (q) => {
    await lockCart(q, user.id);
    const lines = (await loadCart(q, user)).lines.filter((l) => l.dish.id === dishId);
    if (!lines.length) throw new DomainError("NOT_FOUND", `Dish ${plainLabel(dishId)} is not in the cart.`);
    // Group carts can hold one dish under several people; unless told otherwise, the owner's own line changes.
    const line = lines.find((l) => l.added_by === (addedBy ?? "")) ?? lines[0];
    if (quantity === 0) await q.query("delete from cart_items where user_id = $1 and dish_id = $2 and added_by = $3", [user.id, dishId, line.added_by]);
    else await q.query("update cart_items set quantity = $4 where user_id = $1 and dish_id = $2 and added_by = $3", [user.id, dishId, line.added_by, quantity]);
    return cartView(await loadCart(q, user), user);
  });
}

export async function clearCart(db: Db, user: User) {
  await db.tx(async (q) => {
    await lockCart(q, user.id);
    await emptyCart(q, user.id);
  });
  return viewCart(db, user);
}

export async function emptyCart(q: Queryable, userId: string) {
  await q.query("delete from cart_items where user_id = $1", [userId]);
  await q.query("update carts set restaurant_id = null, avoid = '[]', diet_override = null, max_total = null, updated_at = now() where user_id = $1", [userId]);
}

async function dropDisallowed(q: Queryable, user: User) {
  const cart = await loadCart(q, user);
  const c = constraintsFor(user, cart.row);
  const bad = cart.lines.filter((l) => violations(l.dish, c).length);
  for (const l of bad) await q.query("delete from cart_items where user_id = $1 and dish_id = $2", [user.id, l.dish.id]);
  return bad.map((l) => plainLabel(l.dish.name));
}

/** Store limits the user stated in chat, so that the cart enforces them and not the model's memory. */
export async function applyStatedLimits(db: Db, user: User, s: { avoid: string[]; diet: Diet | null; max_total: number | null }) {
  if (!s.avoid.length && !s.diet && s.max_total === null) return { removed: [] as string[] };
  return db.tx(async (q) => {
    const row = await lockCart(q, user.id);
    const avoid = normalizeAllergens([...row.avoid, ...s.avoid]);
    const diet = s.diet ? stricterDiet(row.diet_override ?? user.diet, s.diet) : row.diet_override;
    await q.query("update carts set avoid = $2::jsonb, diet_override = $3, max_total = $4 where user_id = $1",
      [user.id, JSON.stringify([...avoid.known, ...avoid.unknown]), diet, s.max_total ?? row.max_total]);
    return { removed: await dropDisallowed(q, user) };
  });
}
