import { cancelOrder } from "@/domain/orders";
import { authed } from "@/lib/http";

export const POST = authed<{ id: string }>(({ db, user, params }) => cancelOrder(db, user, params.id));
