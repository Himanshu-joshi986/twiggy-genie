import path from "node:path";
import { readFile } from "node:fs/promises";
import { SCHEMA_SQL } from "./schema";

export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}
export interface Db extends Queryable {
  exec(sql: string): Promise<void>;
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
}

/** Postgres text cannot hold a NUL character. Drop it here, so that no input anywhere can turn into a 500. */
const clean = (params?: unknown[]) => params?.map((p) => (typeof p === "string" ? p.replaceAll("\0", "") : p));

/** Hosted Postgres (Neon). */
async function openPostgres(connectionString: string): Promise<Db> {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 5_000, connectionTimeoutMillis: 15_000 });
  // On Vercel, close idle connections before the function is suspended; otherwise the next request may get a dead one.
  if (process.env.VERCEL) (await import("@vercel/functions")).attachDatabasePool(pool);
  // An idle connection dropped by the server must not crash the process.
  pool.on("error", (e) => console.error("[db] idle client error", e.message));
  return {
    query: async <T,>(sql: string, params?: unknown[]) => ({ rows: (await pool.query(sql, clean(params))).rows as T[] }),
    exec: async (sql) => void (await pool.query(sql)),
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const out = await fn({
          query: async <T,>(sql: string, params?: unknown[]) => ({ rows: (await client.query(sql, clean(params))).rows as T[] }),
        });
        await client.query("commit");
        return out;
      } catch (e) {
        await client.query("rollback").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
  };
}

/** Embedded Postgres so a clone runs with no database to install. */
export async function openPglite(dir?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (dir) await (await import("node:fs/promises")).mkdir(dir, { recursive: true });
  const pg = dir ? new PGlite(dir) : new PGlite();
  const db: Db = {
    query: async <T,>(sql: string, params?: unknown[]) => ({ rows: (await pg.query<T>(sql, clean(params) as never[])).rows }),
    exec: async (sql) => void (await pg.exec(sql)),
    tx: (fn) =>
      pg.transaction((t) =>
        fn({ query: async <T,>(sql: string, params?: unknown[]) => ({ rows: (await t.query<T>(sql, clean(params) as never[])).rows }) }),
      ) as never,
  };
  await setupDatabase(db);
  return db;
}

/** Create tables and load the dataset. Safe to run repeatedly. */
export async function setupDatabase(db: Db) {
  await db.exec(SCHEMA_SQL);
  const load = async (f: string) => readFile(path.join(process.cwd(), "data", f), "utf8");
  const [restaurants, dishes] = await Promise.all([load("restaurants.json"), load("dishes.json")]);
  await db.query(
    `insert into restaurants
     select * from jsonb_to_recordset($1::jsonb) as r(id text, name text, city text, cuisine text, description text,
       lat double precision, lng double precision, rating double precision, open_hours text, is_open boolean, price_band integer)
     on conflict (id) do nothing`,
    [restaurants],
  );
  await db.query(
    `insert into dishes
     select * from jsonb_to_recordset($1::jsonb) as d(id text, restaurant_id text, name text, veg_type text, jain_friendly boolean,
       spice_level integer, allergens jsonb, price integer, prep_minutes integer, rating double precision)
     on conflict (id) do nothing`,
    [dishes],
  );
}

const store = globalThis as unknown as { __twiggyDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  store.__twiggyDb ??= open().catch((e) => {
    store.__twiggyDb = undefined; // let the next request retry
    throw e;
  });
  return store.__twiggyDb;
}

async function open(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) return openPostgres(url);
  if (process.env.VERCEL) throw new Error("DATABASE_URL is not set. Connect a Neon database to this Vercel project, for the Production environment, and redeploy.");
  const db = await openPglite(process.env.PGLITE_DIR || undefined);
  await (await import("../domain/users")).seedTestLogins(db); // hosted databases get these from npm run db:setup
  return db;
}

/** Tests inject their own database. */
export function setDb(db: Db) {
  store.__twiggyDb = Promise.resolve(db);
}
