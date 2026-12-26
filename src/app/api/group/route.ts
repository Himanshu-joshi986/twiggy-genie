import { createGroupLink } from "@/domain/group";
import { authed } from "@/lib/http";

export const POST = authed(({ db, user }) => createGroupLink(db, user.id));
