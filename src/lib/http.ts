import { DomainError } from "../domain/errors";
import { rateLimit, userForToken } from "../domain/users";
import type { User } from "../domain/types";
import { getDb, type Db } from "./db";

export const SESSION_COOKIE = "twiggy_session";
const SESSION_DAYS = 30;

export function sessionCookie(token: string) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? SESSION_DAYS * 86_400 : 0}${secure}`;
}
export const bearer = (req: Request) => req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? null;
export const sessionToken = (req: Request) =>
  bearer(req) ?? req.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1) ?? null;

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new DomainError("INVALID_INPUT", "Send a JSON object.");
  return body as Record<string, unknown>;
}

export const limitByIp = (db: Db, req: Request, what: string, max: number, seconds: number) =>
  rateLimit(db, `${what}:${req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local"}`, max, seconds);

type Handler<P> = (ctx: { req: Request; db: Db; user: User; params: P }) => Promise<Response | object>;
type RouteContext<P> = { params: Promise<P> };

const toResponse = (r: Response | object) => (r instanceof Response ? r : Response.json(r));
export function errorResponse(e: unknown) {
  if (e instanceof DomainError) return Response.json(e.toJSON(), { status: e.status });
  console.error("[api]", e);
  return Response.json({ error: "INTERNAL", message: "Something went wrong. Please try again." }, { status: 500 });
}

/** Route wrapper: the user always comes from the token, never from the URL or the body. */
export const authed = <P = Record<string, never>>(handler: Handler<P>) => async (req: Request, ctx: RouteContext<P>) => {
  try {
    const db = await getDb();
    const token = sessionToken(req);
    const user = token ? await userForToken(db, token) : null;
    if (!user) throw new DomainError("UNAUTHORIZED", "Log in first, or send a valid bearer token.");
    return toResponse(await handler({ req, db, user, params: await ctx.params }));
  } catch (e) {
    return errorResponse(e);
  }
};

export const open = (handler: (ctx: { req: Request; db: Db }) => Promise<Response | object>) => async (req: Request) => {
  try {
    return toResponse(await handler({ req, db: await getDb() }));
  } catch (e) {
    return errorResponse(e);
  }
};
