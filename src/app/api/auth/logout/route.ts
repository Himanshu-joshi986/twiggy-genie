import { open, sessionCookie, sessionToken } from "@/lib/http";
import { revokeToken } from "@/domain/users";

export const POST = open(async ({ req, db }) => {
  const token = sessionToken(req);
  if (token) await revokeToken(db, token);
  return Response.json({ ok: true }, { headers: { "Set-Cookie": sessionCookie("") } });
});
