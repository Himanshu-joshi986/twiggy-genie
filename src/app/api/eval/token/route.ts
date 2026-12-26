import { limitByIp, open, readJson } from "@/lib/http";
import { createTestUser, issueToken } from "@/domain/users";

/** Contract endpoint for the automated tests: a fresh user with this profile, and a bearer token for /mcp. */
export const POST = open(async ({ req, db }) => {
  await limitByIp(db, req, "eval-token", 3000, 3600);
  const user = await createTestUser(db, await readJson(req));
  return { ...(await issueToken(db, user.id, "eval", 7)), user_id: user.id };
});
