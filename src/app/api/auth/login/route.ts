import { limitByIp, open, readJson, sessionCookie } from "@/lib/http";
import { issueToken, logIn, rateLimit } from "@/domain/users";

export const POST = open(async ({ req, db }) => {
  const body = await readJson(req);
  await limitByIp(db, req, "login", 60, 900);
  await rateLimit(db, `login:${String(body.email).toLowerCase().slice(0, 200)}`, 20, 900);
  const user = await logIn(db, body);
  const { token } = await issueToken(db, user.id, "web", 30);
  return Response.json({ user }, { headers: { "Set-Cookie": sessionCookie(token) } });
});
