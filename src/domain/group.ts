import { randomBytes } from "node:crypto";
import type { Db } from "../lib/db";
import { addToCart, cartView, constraintsFor, loadCart } from "./cart";
import { normalizeAllergens, normalizeDiet, plainLabel } from "./constraints";
import { DomainError } from "./errors";
import { getMenu } from "./search";
import { getUser } from "./users";

const HOURS = 3;

export async function createGroupLink(db: Db, userId: string) {
  const code = randomBytes(9).toString("base64url");
  const expires = new Date(Date.now() + HOURS * 3_600_000);
  await db.query("delete from group_links where host_user_id = $1", [userId]);
  await db.query("insert into group_links(code, host_user_id, expires_at) values ($1,$2,$3)", [code, userId, expires]);
  return { code, expires_at: expires.toISOString() };
}

async function hostOf(db: Db, code: string) {
  const row = (await db.query<{ host_user_id: string }>("select host_user_id from group_links where code = $1 and expires_at > now()", [code])).rows[0];
  const host = row && (await getUser(db, row.host_user_id));
  if (!host) throw new DomainError("NOT_FOUND", "This group link has expired. Ask your friend for a new one.");
  return host;
}

/** What a friend with the link sees: the menu and who added what. Never the host's address, email or allergies. */
export async function groupView(db: Db, code: string) {
  const host = await hostOf(db, code);
  const cart = await loadCart(db, host);
  const view = cartView(cart, host);
  const menu = view.restaurant ? await getMenu(db, host, constraintsFor(host, cart.row), view.restaurant.restaurant_id, true) : null;
  return {
    host_name: plainLabel(host.name, 24), restaurant_name: view.restaurant?.name ?? null, total: view.total,
    items: view.items.map((i) => ({ name: i.name, quantity: i.quantity, line_total: i.line_total, added_by: i.added_by })),
    menu: menu?.dishes.map((d) => ({ dish_id: d.dish_id, name: d.name, price: d.price, veg_type: d.veg_type, spice_level: d.spice_level, allergens: d.allergens })) ?? [],
  };
}

/** The host's rules always apply to the shared cart; the friend's own diet and allergies are checked on top. */
export async function groupAdd(db: Db, code: string, input: Record<string, unknown>) {
  const host = await hostOf(db, code);
  const name = plainLabel(String(input.name ?? ""), 24);
  if (!name) throw new DomainError("INVALID_INPUT", "Enter your name first.");
  const cart = await loadCart(db, host);
  if (!cart.lines.length) throw new DomainError("CART_EMPTY", `${plainLabel(host.name, 24)} has not picked a restaurant yet.`);
  const allergens = normalizeAllergens(Array.isArray(input.allergens) ? input.allergens.map(String).slice(0, 20) : []);
  await addToCart(db, host, {
    dish_id: String(input.dish_id ?? ""), quantity: 1, added_by: name,
    also_check: { diet: normalizeDiet(String(input.diet ?? "nonveg")) ?? "nonveg", allergens: allergens.known, other_allergens: allergens.unknown },
  });
  return groupView(db, code);
}
