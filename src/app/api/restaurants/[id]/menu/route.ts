import { constraintsFor, loadCart } from "@/domain/cart";
import { getMenu } from "@/domain/search";
import { authed } from "@/lib/http";

export const GET = authed<{ id: string }>(async ({ db, user, params }) =>
  getMenu(db, user, constraintsFor(user, (await loadCart(db, user)).row), params.id));
