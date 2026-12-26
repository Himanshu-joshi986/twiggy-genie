import { createMcpHandler } from "@modelcontextprotocol/server";
import { getDb } from "@/lib/db";
import { bearer } from "@/lib/http";
import { getUser, userForToken } from "@/domain/users";
import { createTwiggyServer } from "@/mcp/server";

export const maxDuration = 60;

/**
 * Stateless Streamable HTTP. One endpoint serves both the 2026-07-28 protocol and older clients that still
 * send `initialize`; a fresh server is built per request, so there is no session to lose or to mix up.
 */
const handler = createMcpHandler(async ({ authInfo }) => {
  const db = await getDb();
  const user = await getUser(db, authInfo!.clientId);
  if (!user) throw new Error("User no longer exists");
  return createTwiggyServer(db, user);
}, { onerror: (e) => console.error("[mcp]", e.message) });

// Auth is a bearer header and never a cookie, so allowing any origin exposes nothing. MCP Inspector needs it.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "*, Authorization",
  "Access-Control-Expose-Headers": "*, WWW-Authenticate",
};

async function serve(req: Request) {
  let res: Response;
  try {
    const token = bearer(req);
    const user = token ? await userForToken(await getDb(), token) : null;
    res = user
      ? await handler.fetch(req, { authInfo: { token: token!, clientId: user.id, scopes: ["order"] } })
      : Response.json(
          { jsonrpc: "2.0", id: null, error: { code: -32001, message: "Missing, invalid or expired bearer token. Get one from the Twiggy web app or POST /api/eval/token." } },
          { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="twiggy"' } });
  } catch (e) {
    console.error("[mcp]", e);
    res = Response.json({ jsonrpc: "2.0", id: null, error: { code: -32603, message: "Internal error" } }, { status: 500 });
  }
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
}

export { serve as GET, serve as POST, serve as DELETE };
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
