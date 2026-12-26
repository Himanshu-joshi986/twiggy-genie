import { DomainError } from "../src/domain/errors";
import { signUp } from "../src/domain/users";
import { getDb, setupDatabase } from "../src/lib/db";

const db = await getDb();
await setupDatabase(db);
// Public test logins, listed in the README.
const DEMO = [
  { email: "veg@twiggy.test", name: "Asha", diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 },
  { email: "nonveg@twiggy.test", name: "Kabir", diet: "nonveg", allergens: ["shellfish"], city: "Chennai", budget: 800 },
];
for (const d of DEMO) {
  await signUp(db, { ...d, password: "twiggy-demo" }).catch((e) => {
    if (!(e instanceof DomainError && e.code === "EMAIL_TAKEN")) throw e;
  });
}
const { rows } = await db.query<{ r: number; d: number }>("select (select count(*)::int from restaurants) r, (select count(*)::int from dishes) d");
console.log(`Database ready: ${rows[0].r} restaurants, ${rows[0].d} dishes`);
process.exit(0);
