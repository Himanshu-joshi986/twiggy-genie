import { previewOrder } from "@/domain/orders";
import { authed } from "@/lib/http";

export const POST = authed(({ db, user }) => previewOrder(db, user));
