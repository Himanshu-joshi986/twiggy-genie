import { limitByIp, open, readJson, sessionCookie } from "@/lib/http";
import { issueToken, signUp } from "@/domain/users";

export const POST = open(async ({ req, db }) => {
  await limitByIp(db, req, "signup", 20, 3600);
  const user = await signUp(db, await readJson(req));
  const { token } = await issueToken(db, user.id, "web", 30);
  return Response.json({ user }, { status: 201, headers: { "Set-Cookie": sessionCookie(token) } });
});
