import { trackOrder } from "@/domain/orders";
import { authed } from "@/lib/http";

export const GET = authed<{ id: string }>(({ db, user, params }) => trackOrder(db, user, params.id));
