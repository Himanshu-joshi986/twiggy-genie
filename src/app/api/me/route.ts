import { authed, readJson } from "@/lib/http";
import { updateProfile } from "@/domain/users";

export const GET = authed(async ({ user }) => ({ user }));
export const PUT = authed(async ({ req, db, user }) => ({ user: await updateProfile(db, user, await readJson(req)) }));
