import { groupAdd, groupView } from "@/domain/group";
import { getDb } from "@/lib/db";
import { errorResponse, limitByIp, readJson } from "@/lib/http";

type Ctx = { params: Promise<{ code: string }> };

/** No login: holding the unguessable link is the permission, and it only allows adding dishes. */
export async function GET(_req: Request, { params }: Ctx) {
  try {
    return Response.json(await groupView(await getDb(), (await params).code));
  } catch (e) {
    return errorResponse(e);
  }
}
export async function POST(req: Request, { params }: Ctx) {
  try {
    const db = await getDb();
    await limitByIp(db, req, "group-add", 120, 3600);
    return Response.json(await groupAdd(db, (await params).code, await readJson(req)));
  } catch (e) {
    return errorResponse(e);
  }
}
