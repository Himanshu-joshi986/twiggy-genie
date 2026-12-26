import { clearCart, viewCart } from "@/domain/cart";
import { authed } from "@/lib/http";

export const GET = authed(({ db, user }) => viewCart(db, user));
export const DELETE = authed(({ db, user }) => clearCart(db, user));
