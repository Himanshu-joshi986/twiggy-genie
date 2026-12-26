import { DomainError } from "@/domain/errors";
import { orderHistory, placeOrder } from "@/domain/orders";
import { authed, readJson } from "@/lib/http";

export const GET = authed(({ db, user }) => orderHistory(db, user));
export const POST = authed(async ({ req, db, user }) => {
  const { confirmation_id } = await readJson(req);
  if (typeof confirmation_id !== "string") throw new DomainError("CONFIRMATION_INVALID", "confirmation_id is required. Call POST /api/orders/preview first.");
  return placeOrder(db, user, confirmation_id);
});
