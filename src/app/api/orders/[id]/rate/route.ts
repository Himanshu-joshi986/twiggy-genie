import { rateOrder } from "@/domain/orders";
import { authed, readJson } from "@/lib/http";

export const POST = authed<{ id: string }>(async ({ req, db, user, params }) => rateOrder(db, user, params.id, (await readJson(req)).stars));
