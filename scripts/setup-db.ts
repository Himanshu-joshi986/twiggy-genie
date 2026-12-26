import { seedTestLogins } from "../src/domain/users";
import { getDb, setupDatabase } from "../src/lib/db";

const db = await getDb();
await setupDatabase(db);
await seedTestLogins(db);
const { rows } = await db.query<{ r: number; d: number }>("select (select count(*)::int from restaurants) r, (select count(*)::int from dishes) d");
console.log(`Database ready: ${rows[0].r} restaurants, ${rows[0].d} dishes`);
process.exit(0);
