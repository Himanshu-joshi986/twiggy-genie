import { openPglite, setDb, type Db } from "../src/lib/db";
import { createTestUser, issueToken } from "../src/domain/users";
import { DomainError } from "../src/domain/errors";
import type { Dish, Restaurant, User } from "../src/domain/types";

export async function freshDb(): Promise<Db> {
  const db = await openPglite();
  setDb(db);
  return db;
}
export const makeUser = (db: Db, profile: object = {}): Promise<User> => createTestUser(db, { diet: "nonveg", city: "Bengaluru", budget: 2000, ...profile });
export const makeToken = async (db: Db, user: User) => (await issueToken(db, user.id, "test", 1)).token;

export async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "OK";
  } catch (e) {
    if (e instanceof DomainError) return e.code;
    throw e;
  }
}
export async function findDish(db: Db, city: string, where: string): Promise<Dish & { r: Restaurant }> {
  const { rows } = await db.query<Dish>(`select d.* from dishes d join restaurants r on r.id = d.restaurant_id where r.city = $1 and ${where} order by d.id limit 1`, [city]);
  if (!rows[0]) throw new Error(`no dish: ${city} ${where}`);
  return rows[0] as Dish & { r: Restaurant };
}
