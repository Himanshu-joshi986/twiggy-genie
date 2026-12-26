import { createHash, randomBytes } from "node:crypto";
import type { Db, Queryable } from "../lib/db";
import { cartView, constraintsFor, emptyCart, loadCart, lockCart, type Cart } from "./cart";
import { plainLabel, violations } from "./constraints";
import { DomainError } from "./errors";
import type { Dish, User } from "./types";

export const HIGH_VALUE_LIMIT = 2000;
export const CONFIRMATION_TTL_MINUTES = 10;

const id = (prefix: string, bytes = 16) => `${prefix}_${randomBytes(bytes).toString("base64url")}`;

/** Everything the user is agreeing to. If any of it changes, an earlier "yes" no longer counts. */
function fingerprint(cart: Cart, user: User) {
  const c = constraintsFor(user, cart.row);
  const lines = cart.lines.map((l) => [l.dish.id, l.added_by, l.quantity, l.dish.price]).sort();
  return createHash("sha256").update(JSON.stringify([cart.restaurant?.id, lines, cart.total, user.city, user.address_line, user.lat, user.lng, c])).digest("hex");
}

/** Run at preview AND again at placement: a profile, price or restaurant can change in between. */
function assertOrderable(cart: Cart, user: User) {
  if (!cart.lines.length || !cart.restaurant) throw new DomainError("CART_EMPTY", "The cart is empty. Add a dish first.");
  if (!cart.restaurant.is_open) throw new DomainError("RESTAURANT_CLOSED", `${plainLabel(cart.restaurant.name)} is closed and is not taking orders.`);
  if (cart.restaurant.city !== user.city) throw new DomainError("OUT_OF_DELIVERY_AREA", `${plainLabel(cart.restaurant.name)} does not deliver to ${user.city}.`);
  const c = constraintsFor(user, cart.row);
  for (const { dish } of cart.lines) {
    const v = violations(dish, c);
    if (v.length) throw new DomainError(v[0].code, `Cannot order ${plainLabel(dish.name)}: ${v.map((x) => x.reason).join("; ")}. Remove it from the cart first.`, { dish_id: dish.id });
  }
  if (cart.row.max_total !== null && cart.total > cart.row.max_total)
    throw new DomainError("OVER_STATED_LIMIT", `The total ₹${cart.total} is above the ₹${cart.row.max_total} limit the user set. Suggest something cheaper, or ask them for a new limit.`);
}

function extraConfirmationReasons(cart: Cart, user: User) {
  const reasons: string[] = [];
  if (cart.total > HIGH_VALUE_LIMIT) reasons.push(`the total ₹${cart.total} is above ₹${HIGH_VALUE_LIMIT}`);
  // An explicit limit in this conversation replaces the profile's default budget.
  if (cart.row.max_total === null && user.budget !== null && cart.total > user.budget) reasons.push(`the total ₹${cart.total} is above the usual budget of ₹${user.budget}`);
  const unverified = constraintsFor(user, cart.row).other_allergens;
  if (unverified.length) reasons.push(`dish data has no labels for ${unverified.join(", ")}, so it cannot be verified`);
  return reasons;
}

async function issueConfirmation(q: Queryable, user: User, cart: Cart, stage: 1 | 2, reasons: string[]) {
  // Only the newest confirmation is usable.
  await q.query("update confirmations set expires_at = now() where user_id = $1 and used_at is null and expires_at > now()", [user.id]);
  const row = {
    id: id("conf", 18),
    expires_at: new Date(Date.now() + CONFIRMATION_TTL_MINUTES * 60_000),
  };
  await q.query("insert into confirmations(id, user_id, cart_hash, total, stage, reasons, created_at, expires_at) values ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)",
    [row.id, user.id, fingerprint(cart, user), cart.total, stage, JSON.stringify(reasons), new Date(), row.expires_at]);
  return row;
}

export async function previewOrder(db: Db, user: User, opts: { max_total?: number } = {}) {
  return db.tx(async (q) => {
    await lockCart(q, user.id);
    if (opts.max_total !== undefined) await q.query("update carts set max_total = $2 where user_id = $1", [user.id, Math.min(Math.floor(opts.max_total), 1_000_000)]);
    const cart = await loadCart(q, user);
    assertOrderable(cart, user);
    const reasons = extraConfirmationReasons(cart, user);
    const conf = await issueConfirmation(q, user, cart, 1, reasons);
    return {
      confirmation_id: conf.id,
      expires_at: conf.expires_at.toISOString(),
      cart: cartView(cart, user),
      delivery_address: `${plainLabel(user.address_line, 160)}, ${user.city}`,
      requires_second_confirmation: reasons.length > 0,
      second_confirmation_reasons: reasons,
      next_step: "Show the user the items, total, address and ETA, and wait for their explicit yes. Only then call place_order with this confirmation_id.",
    };
  });
}

interface ConfirmationRow { id: string; cart_hash: string; stage: number; created_at: Date; expires_at: Date; used_at: Date | null }

export async function placeOrder(db: Db, user: User, confirmationId: string) {
  return db.tx(async (q) => {
    // Same lock order as every cart write: a double click or a retry waits here, then finds the id already used.
    await lockCart(q, user.id);
    const conf = (await q.query<ConfirmationRow>("select * from confirmations where id = $1 and user_id = $2 for update", [confirmationId, user.id])).rows[0];
    if (!conf) throw new DomainError("CONFIRMATION_INVALID", "This confirmation_id was not issued to this user. Call preview_order, show the preview, and get a yes first.");
    if (conf.used_at) throw new DomainError("CONFIRMATION_USED", "This confirmation_id has already been used. Nothing new was ordered.");
    if (new Date(conf.expires_at).getTime() <= Date.now()) throw new DomainError("CONFIRMATION_EXPIRED", "This confirmation_id has expired or was replaced by a newer preview. Call preview_order again.");

    const cart = await loadCart(q, user);
    if (fingerprint(cart, user) !== conf.cart_hash) throw new DomainError("CART_CHANGED", "The cart, price or address changed after the preview. Call preview_order again and show the new total.");
    assertOrderable(cart, user);

    const reasons = extraConfirmationReasons(cart, user);
    await q.query("update confirmations set used_at = now() where id = $1", [conf.id]);
    if (reasons.length && conf.stage === 1) {
      const second = await issueConfirmation(q, user, cart, 2, reasons);
      return {
        status: "NEEDS_SECOND_CONFIRMATION" as const,
        order: null,
        confirmation_id: second.id,
        reasons,
        message: `NOT ORDERED YET. Ask the user again, because ${reasons.join(" and ")}. If they say yes a second time, call place_order with this new confirmation_id.`,
      };
    }

    const orderId = id("ord", 9);
    const now = new Date();
    await q.query("insert into orders(id, user_id, restaurant_id, confirmation_id, status, total, eta_minutes, delivery_address, placed_at) values ($1,$2,$3,$4,'PLACED',$5,$6,$7,$8)",
      [orderId, user.id, cart.restaurant!.id, conf.id, cart.total, cart.eta, `${plainLabel(user.address_line, 160)}, ${user.city}`, now]);
    for (const l of cart.lines)
      await q.query("insert into order_items(order_id, dish_id, added_by, name, quantity, unit_price) values ($1,$2,$3,$4,$5,$6)", [orderId, l.dish.id, l.added_by, plainLabel(l.dish.name), l.quantity, l.dish.price]);
    await q.query("insert into order_events(order_id, status, at) values ($1, 'PLACED', $2)", [orderId, now]);
    await emptyCart(q, user.id);
    return { status: "PLACED" as const, order: await orderView(q, orderId), confirmation_id: null, reasons: [] as string[], message: `Order placed. Track it with order_id ${orderId}.` };
  });
}

/* ---------- lifecycle simulator ---------- */

export const FLOW = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
export type OrderStatus = (typeof FLOW)[number] | "CANCELLED";

/** Seconds after placement at which each status starts. Compressed so that a demo finishes in 3 minutes. */
export const SCHEDULE: Record<(typeof FLOW)[number], number> = { PLACED: 0, ACCEPTED: 15, PREPARING: 60, OUT_FOR_DELIVERY: 120, DELIVERED: 180 };

interface OrderRow { id: string; user_id: string; restaurant_id: string; status: OrderStatus; total: number; eta_minutes: number; delivery_address: string; placed_at: Date; rating: number | null }

/**
 * Status is a function of elapsed time, caught up whenever someone looks. There is no background worker
 * to die or sleep on serverless, and every transition still gets a row with the time it was due.
 */
async function advance(q: Queryable, order: OrderRow, now: number) {
  if (order.status === "CANCELLED" || order.status === "DELIVERED") return;
  const placed = new Date(order.placed_at).getTime();
  for (const status of FLOW.slice(FLOW.indexOf(order.status) + 1)) {
    const due = placed + SCHEDULE[status] * 1000;
    if (due > now) break;
    await q.query("insert into order_events(order_id, status, at) values ($1,$2,$3) on conflict do nothing", [order.id, status, new Date(due)]);
    await q.query("update orders set status = $2 where id = $1", [order.id, status]);
    order.status = status;
  }
}

async function lockOrder(q: Queryable, user: User, orderId?: string) {
  const { rows } = orderId
    ? await q.query<OrderRow>("select * from orders where id = $1 and user_id = $2 for update", [orderId, user.id])
    : await q.query<OrderRow>("select * from orders where user_id = $1 order by placed_at desc limit 1 for update", [user.id]);
  if (!rows[0]) throw new DomainError("NOT_FOUND", orderId ? `No order ${plainLabel(orderId)} belongs to this user.` : "This user has no orders yet.");
  return rows[0];
}

async function orderView(q: Queryable, orderId: string) {
  const o = (await q.query<OrderRow & { restaurant_name: string }>("select o.*, r.name restaurant_name from orders o join restaurants r on r.id = o.restaurant_id where o.id = $1", [orderId])).rows[0];
  const items = (await q.query<{ dish_id: string; name: string; quantity: number; unit_price: number }>("select dish_id, name, quantity, unit_price from order_items where order_id = $1 order by dish_id", [orderId])).rows;
  const events = (await q.query<{ status: string; at: Date }>("select status, at from order_events where order_id = $1 order by at", [orderId])).rows;
  return {
    order_id: o.id, status: o.status as string, restaurant_name: plainLabel(o.restaurant_name), restaurant_id: o.restaurant_id, items, total: o.total,
    eta_minutes: o.eta_minutes, delivery_address: o.delivery_address, placed_at: new Date(o.placed_at).toISOString(),
    timeline: events.map((e) => ({ status: e.status, at: new Date(e.at).toISOString() })),
    can_cancel: o.status === "PLACED" || o.status === "ACCEPTED", rating: o.rating,
  };
}

export async function trackOrder(db: Db, user: User, orderId?: string, now = Date.now()) {
  return db.tx(async (q) => {
    const order = await lockOrder(q, user, orderId);
    await advance(q, order, now);
    return orderView(q, order.id);
  });
}

export async function cancelOrder(db: Db, user: User, orderId?: string, now = Date.now()) {
  return db.tx(async (q) => {
    const order = await lockOrder(q, user, orderId);
    await advance(q, order, now); // judge by the true status, not the last one somebody happened to read
    if (order.status !== "PLACED" && order.status !== "ACCEPTED")
      return { error: order.status }; // return, so that the status catch-up above still commits
    await q.query("update orders set status = 'CANCELLED' where id = $1", [order.id]);
    await q.query("insert into order_events(order_id, status, at) values ($1,'CANCELLED',$2)", [order.id, new Date(now)]);
    return orderView(q, order.id);
  }).then((r) => {
    if ("error" in r) throw new DomainError("CANNOT_CANCEL", r.error === "CANCELLED" ? "This order is already cancelled." : `Too late to cancel: the order is ${r.error}. Orders can be cancelled until the kitchen starts preparing them.`);
    return r;
  });
}

/** One to five stars, once the food has arrived. A dish from an order rated 1 or 2 is no longer offered as a "usual". */
export async function rateOrder(db: Db, user: User, orderId: string, stars: unknown, now = Date.now()) {
  if (typeof stars !== "number" || !Number.isInteger(stars) || stars < 1 || stars > 5) throw new DomainError("INVALID_INPUT", "stars must be a whole number from 1 to 5.");
  return db.tx(async (q) => {
    const order = await lockOrder(q, user, orderId);
    await advance(q, order, now);
    if (order.status !== "DELIVERED") return null;
    await q.query("update orders set rating = $2 where id = $1", [order.id, stars]);
    return orderView(q, order.id);
  }).then((r) => {
    if (!r) throw new DomainError("INVALID_INPUT", "You can rate an order once it has been delivered.");
    return r;
  });
}

/** Past orders and "usuals", filtered by what the user can eat today. */
export async function orderHistory(db: Db, user: User, restaurantQuery?: string) {
  const recent = (await db.query<{ id: string }>("select id from orders where user_id = $1 order by placed_at desc limit 5", [user.id])).rows;
  const orders = [];
  for (const { id } of recent) orders.push(await trackOrder(db, user, id));
  const c = constraintsFor(user, (await loadCart(db, user)).row);
  const { rows } = await db.query<Dish & { times: number; restaurant_name: string; is_open: boolean }>(
    `select d.*, r.name restaurant_name, r.is_open, sum(i.quantity)::int times
     from order_items i join orders o on o.id = i.order_id join dishes d on d.id = i.dish_id join restaurants r on r.id = d.restaurant_id
     where o.user_id = $1 and o.status <> 'CANCELLED' and r.city = $2 and ($3::text is null or r.name ilike '%' || $3 || '%')
     group by d.id, r.name, r.is_open having coalesce(avg(o.rating), 5) > 2 order by times desc, max(o.placed_at) desc limit 5`,
    [user.id, user.city, restaurantQuery?.trim().replace(/['’]s$/i, "").replace(/[%_\\]/g, "") || null]);
  return {
    recent_orders: orders,
    usuals: rows.filter((d) => violations(d, c).length === 0).map((d) => ({
      dish_id: d.id, name: plainLabel(d.name), restaurant_id: d.restaurant_id, restaurant_name: plainLabel(d.restaurant_name), times_ordered: d.times, price: d.price, is_open: d.is_open,
    })),
  };
}
