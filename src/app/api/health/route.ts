import { open } from "@/lib/http";

export const dynamic = "force-dynamic";
export const GET = open(async ({ db }) => ({ ok: true, ...(await db.query<{ dishes: number }>("select count(*)::int dishes from dishes")).rows[0] }));
