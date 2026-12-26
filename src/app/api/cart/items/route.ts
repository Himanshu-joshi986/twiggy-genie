import { addToCart, setQuantity } from "@/domain/cart";
import { DomainError } from "@/domain/errors";
import { authed, readJson } from "@/lib/http";
import * as z from "zod";

const add = z.object({ dish_id: z.string(), quantity: z.number().int().min(1).max(50).default(1), replace_cart: z.boolean().optional() });
const set = z.object({ dish_id: z.string(), quantity: z.number().int().min(0).max(50), added_by: z.string().max(24).optional() });

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new DomainError("INVALID_INPUT", r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  return r.data;
}

export const POST = authed(async ({ req, db, user }) => addToCart(db, user, parse(add, await readJson(req))));
export const PATCH = authed(async ({ req, db, user }) => {
  const { dish_id, quantity, added_by } = parse(set, await readJson(req));
  return setQuantity(db, user, dish_id, quantity, added_by);
});
