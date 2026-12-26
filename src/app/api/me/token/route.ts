import { authed } from "@/lib/http";
import { issueToken, rateLimit } from "@/domain/users";

/** A personal token to paste into Claude Desktop, Cursor or MCP Inspector. Shown once; only its hash is stored. */
export const POST = authed(async ({ db, user }) => {
  await rateLimit(db, `mcp-token:${user.id}`, 20, 3600);
  return issueToken(db, user.id, "mcp", 60);
});
