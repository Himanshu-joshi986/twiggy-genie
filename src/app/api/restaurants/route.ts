import { constraintsFor, loadCart } from "@/domain/cart";
import { DomainError } from "@/domain/errors";
import { browse } from "@/domain/browse";
import { resolveCuisine } from "@/domain/search";
import { authed } from "@/lib/http";
import * as z from "zod";

const flag = z.enum(["true", "false"]).transform((v) => v === "true");
const num = z.coerce.number().nonnegative();
const query = z.object({
  query: z.string().max(120), cuisine: z.string().max(120).describe("One cuisine, or several with commas"), veg_only: flag, max_price: num, min_rating: num, max_eta_minutes: num,
  min_spice: num, max_spice: num, include_closed: flag, sort: z.enum(["best", "price", "eta", "rating"]), limit: num.int().min(1).max(20),
}).partial();

export const GET = authed(async ({ req, db, user }) => {
  const p = query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!p.success) throw new DomainError("INVALID_INPUT", p.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  const { cuisine, ...rest } = p.data;
  const cuisines = cuisine?.split(",").map((x) => resolveCuisine(x)).filter((x) => x !== undefined);
  return browse(db, user, constraintsFor(user, (await loadCart(db, user)).row), { ...rest, ...(cuisines?.length && { cuisines }) });
});
