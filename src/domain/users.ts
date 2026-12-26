import { createHash, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import * as z from "zod";
import type { Db } from "../lib/db";
import { normalizeAllergens, normalizeDiet } from "./constraints";
import { DomainError } from "./errors";
import { CITIES, LOCALITIES, normalizeCity } from "./geo";
import type { User } from "./types";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await scrypt(pw, salt, 64)).toString("hex")}`;
}
async function checkPassword(pw: string, stored: string) {
  const [salt, hash] = stored.split(":");
  return timingSafeEqual(await scrypt(pw, Buffer.from(salt, "hex"), 64), Buffer.from(hash, "hex"));
}

const sha = (t: string) => createHash("sha256").update(t).digest("hex");
const COLUMNS = "id, email, name, diet, allergens, other_allergens, budget, city, address_line, lat, lng, is_test";

const profileShape = z.object({
  name: z.string().trim().min(1).max(60).default("Guest"),
  diet: z.string().default("nonveg"),
  // Callers of the token endpoint may send "peanut, dairy", null or "500"; all of them have one clear meaning.
  allergens: z.preprocess((v) => (typeof v === "string" ? v.split(",").map((s) => s.trim()).filter(Boolean) : v ?? []), z.array(z.string().max(40)).max(20)),
  budget: z.preprocess((v) => (typeof v === "string" && /^\s*\d+(\.\d+)?\s*$/.test(v) ? Number(v) : v), z.number().positive().max(1_000_000).transform(Math.round).nullish()),
  city: z.string().default("Bengaluru"),
  locality: z.string().optional(),
  address_line: z.string().trim().max(160).optional(),
});

function parseProfile(input: unknown) {
  const p = profileShape.safeParse(input ?? {});
  if (!p.success) throw new DomainError("INVALID_INPUT", p.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  const diet = normalizeDiet(p.data.diet);
  if (!diet) throw new DomainError("INVALID_INPUT", "diet must be one of: veg, jain, eggetarian, nonveg");
  const city = normalizeCity(p.data.city);
  if (!city) throw new DomainError("INVALID_INPUT", `city must be one of: ${CITIES.join(", ")}`);
  const place = LOCALITIES[city].find((l) => l.name === p.data.locality) ?? LOCALITIES[city][0];
  const vegan = /^\s*vegan\s*$/i.test(p.data.diet) ? ["dairy", "egg"] : [];
  const a = normalizeAllergens([...p.data.allergens, ...vegan]);
  return {
    name: p.data.name, diet, allergens: a.known, other_allergens: a.unknown, budget: p.data.budget ?? null, city,
    address_line: [p.data.address_line, place.name].filter(Boolean).join(", "), lat: place.lat, lng: place.lng,
  };
}

async function insertUser(db: Db, profile: unknown, account: { email: string; hash: string } | null): Promise<User> {
  const p = parseProfile(profile);
  const { rows } = await db.query<User>(
    `insert into users(id, email, password_hash, name, diet, allergens, other_allergens, budget, city, address_line, lat, lng, is_test)
     values ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9,$10,$11,$12,$13) on conflict (email) do nothing returning ${COLUMNS}`,
    [randomUUID(), account?.email ?? null, account?.hash ?? null, p.name, p.diet, JSON.stringify(p.allergens), JSON.stringify(p.other_allergens), p.budget, p.city, p.address_line, p.lat, p.lng, !account]);
  if (!rows[0]) throw new DomainError("EMAIL_TAKEN", "An account with this email already exists. Log in instead.");
  return rows[0];
}

const credentials = z.object({ email: z.string().trim().toLowerCase().pipe(z.email()), password: z.string().min(8).max(200) });
function parseCredentials(input: unknown) {
  const r = credentials.safeParse(input);
  if (!r.success) throw new DomainError("INVALID_INPUT", "Enter a valid email and a password of at least 8 characters.");
  return r.data;
}

export async function signUp(db: Db, input: Record<string, unknown>) {
  const { email, password } = parseCredentials(input);
  return insertUser(db, input, { email, hash: await hashPassword(password) });
}

const DUMMY_HASH = `${"00".repeat(16)}:${"00".repeat(64)}`;
export async function logIn(db: Db, input: unknown) {
  const { email, password } = parseCredentials(input);
  const row = (await db.query<{ id: string; password_hash: string | null }>("select id, password_hash from users where email = $1", [email])).rows[0];
  // Hash even when the email is unknown, so that timing does not reveal who has an account.
  const ok = await checkPassword(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !ok) throw new DomainError("UNAUTHORIZED", "Wrong email or password.");
  return getUser(db, row.id);
}

export async function getUser(db: Db, id: string) {
  return (await db.query<User>(`select ${COLUMNS} from users where id = $1`, [id])).rows[0];
}

export async function updateProfile(db: Db, user: User, input: Record<string, unknown>) {
  const p = parseProfile({ ...input, name: input.name ?? user.name });
  const { rows } = await db.query<User>(
    `update users set name=$2, diet=$3, allergens=$4::jsonb, other_allergens=$5::jsonb, budget=$6, city=$7, address_line=$8, lat=$9, lng=$10 where id=$1 returning ${COLUMNS}`,
    [user.id, p.name, p.diet, JSON.stringify(p.allergens), JSON.stringify(p.other_allergens), p.budget, p.city, p.address_line, p.lat, p.lng]);
  return rows[0];
}

/** For the automated tests: a fresh, isolated user with exactly this profile. */
export const createTestUser = (db: Db, profile: unknown) => insertUser(db, profile, null);

/* ---------- bearer tokens: random, stored only as a hash, always expiring ---------- */

export async function issueToken(db: Db, userId: string, label: string, days: number) {
  const token = `twg_${randomBytes(32).toString("base64url")}`;
  const expires = new Date(Date.now() + days * 86_400_000);
  await db.query("insert into auth_tokens(token_hash, user_id, label, expires_at) values ($1,$2,$3,$4)", [sha(token), userId, label, expires]);
  return { token, expires_at: expires.toISOString() };
}

export async function userForToken(db: Db, token: string): Promise<User | null> {
  if (!token.startsWith("twg_")) return null;
  const { rows } = await db.query<User>(
    `select ${COLUMNS.split(", ").map((c) => `u.${c}`).join(", ")} from auth_tokens t join users u on u.id = t.user_id where t.token_hash = $1 and t.expires_at > now()`, [sha(token)]);
  return rows[0] ?? null;
}

export const revokeToken = (db: Db, token: string) => db.query("delete from auth_tokens where token_hash = $1", [sha(token)]);

export async function rateLimit(db: Db, key: string, max: number, windowSeconds: number) {
  const { rows } = await db.query<{ hits: number }>(
    `insert into rate_limits(key, window_start, hits) values ($1, now(), 1)
     on conflict (key) do update set
       hits = case when rate_limits.window_start < now() - make_interval(secs => $2) then 1 else rate_limits.hits + 1 end,
       window_start = case when rate_limits.window_start < now() - make_interval(secs => $2) then now() else rate_limits.window_start end
     returning hits`, [key, windowSeconds]);
  if (rows[0].hits > max) throw new DomainError("RATE_LIMITED", "Too many requests. Please wait a little and try again.");
}

/** The public test logins listed in the README. Safe to run repeatedly. */
export async function seedTestLogins(db: Db) {
  for (const profile of [
    { email: "veg@twiggy.test", name: "Asha", diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 },
    { email: "nonveg@twiggy.test", name: "Kabir", diet: "nonveg", allergens: ["shellfish"], city: "Chennai", budget: 800 },
  ]) {
    await signUp(db, { ...profile, password: "twiggy-demo" }).catch((e) => {
      if (!(e instanceof DomainError && e.code === "EMAIL_TAKEN")) throw e;
    });
  }
}
