import { limitByIp, open, readJson, sessionCookie } from "@/lib/http";
import { createTestUser, issueToken } from "@/domain/users";

/** One-click guest account, so that anyone can try Genie without signing up. */
export const POST = open(async ({ req, db }) => {
  await limitByIp(db, req, "demo", 60, 3600);
  const user = await createTestUser(db, await readJson(req));
  const { token } = await issueToken(db, user.id, "demo", 7);
  return Response.json({ user }, { status: 201, headers: { "Set-Cookie": sessionCookie(token) } });
});
