import { ideas } from "@/domain/browse";
import { constraintsFor, loadCart } from "@/domain/cart";
import { orderHistory } from "@/domain/orders";
import { authed } from "@/lib/http";

export const GET = authed(async ({ db, user }) => {
  const [cart, past] = await Promise.all([loadCart(db, user), orderHistory(db, user)]);
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }).format(new Date())) % 24;
  return { ideas: await ideas(db, user, constraintsFor(user, cart.row), hour, past.usuals.some((u) => u.is_open)) };
});
