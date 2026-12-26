import type { Db } from "../lib/db";
import { cityRows, CUISINES, searchRestaurants, type SearchInput } from "./search";
import type { Constraints, User } from "./types";

/**
 * Search for the Browse page, plus how many dishes each filter would leave. No city in the dataset has every cuisine
 * (Bengaluru has no biryani kitchen, Chennai has no desserts), so a fixed row of buttons would lead to empty pages.
 */
export async function browse(db: Db, user: User, c: Constraints, input: SearchInput) {
  const rows = await cityRows(db, user.city);
  const count = async (i: SearchInput) => (await searchRestaurants(db, user, c, { ...i, limit: 1 }, rows)).total_matches;
  const [found, cuisines, cheap, quick, spicy, places] = await Promise.all([
    searchRestaurants(db, user, c, input, rows),
    Promise.all(CUISINES.map(async (name) => ({ name, here: await count({ cuisine: name }), now: await count({ ...input, cuisine: name }) }))),
    count({ ...input, max_price: 250 }), count({ ...input, max_eta_minutes: 30 }), count({ ...input, min_spice: 3 }),
    db.query<{ cuisine: string; city: string }>("select distinct cuisine, city from restaurants where is_open order by city"),
  ]);
  const cities = (cuisine: string) => places.rows.filter((p) => p.cuisine === cuisine).map((p) => p.city);
  const missing = cuisines.filter((x) => !x.here);
  return {
    ...found,
    /** Cuisines with something this user can order here. `now` is how many dishes are left with the other filters on. */
    cuisines: cuisines.filter((x) => x.here),
    filters: { cheap, quick, spicy },
    not_here: missing.filter((x) => !cities(x.name).includes(user.city)).map((x) => ({ cuisine: x.name as string, cities: cities(x.name) })),
    not_safe: missing.filter((x) => cities(x.name).includes(user.city)).map((x) => x.name as string),
  };
}

interface Idea { text: string; art: string; find: SearchInput }
const IDEAS: Record<string, Idea[]> = {
  morning: [
    { text: "Idli for breakfast", art: "Idli Sambar", find: { query: "idli" } }, { text: "A dosa under ₹300", art: "Masala Dosa", find: { query: "dosa", max_price: 300 } },
    { text: "Something healthy", art: "Sprouts Chaat", find: { query: "healthy" } },
  ],
  lunch: [
    { text: "Lunch that arrives in 30 minutes", art: "Veg Thali", find: { max_eta_minutes: 30 } }, { text: "A healthy lunch under ₹300", art: "Sprouts Chaat", find: { query: "healthy", max_price: 300 } },
    { text: "North Indian under ₹300", art: "Kadai Paneer", find: { query: "north indian", max_price: 300 } },
  ],
  evening: [
    { text: "Chaat for an evening snack", art: "Pani Puri", find: { query: "chaat" } }, { text: "Something sweet", art: "Gulab Jamun", find: { query: "sweet" } },
    { text: "Something healthy", art: "Sprouts Chaat", find: { query: "healthy" } },
  ],
  dinner: [
    { text: "Something spicy for dinner under ₹300", art: "Kadai Paneer", find: { min_spice: 3, max_price: 300 } }, { text: "Biryani for two", art: "Veg Dum Biryani", find: { query: "biryani" } },
    { text: "Paneer for two", art: "Paneer Butter Masala", find: { query: "paneer" } },
  ],
  late: [
    { text: "A late-night dessert under ₹300", art: "Fruit Custard", find: { query: "dessert", max_price: 300 } }, { text: "Something mild", art: "Idli Sambar", find: { max_spice: 1 } },
    { text: "Something that arrives in 30 minutes", art: "Veg Thali", find: { max_eta_minutes: 30 } },
  ],
};
const ANY_TIME: Idea[] = [
  { text: "Noodles under ₹300", art: "Veg Hakka Noodles", find: { query: "noodles", max_price: 300 } }, { text: "Biryani", art: "Veg Dum Biryani", find: { query: "biryani" } }, { text: "Paneer", art: "Paneer Butter Masala", find: { query: "paneer" } },
  { text: "A dosa", art: "Masala Dosa", find: { query: "dosa" } }, { text: "Something mild", art: "Idli Sambar", find: { max_spice: 1 } }, { text: "Something that arrives in 45 minutes", art: "Chole Bhature", find: { max_eta_minutes: 45 } }, { text: "Something under ₹400", art: "Veg Thali", find: { max_price: 400 } },
];
const mealAt = (hour: number) => (hour >= 5 && hour < 11 ? "morning" : hour >= 11 && hour < 16 ? "lunch" : hour >= 16 && hour < 19 ? "evening" : hour >= 19 && hour < 23 ? "dinner" : "late");

/** Four things to tap that fit the hour in India. Each one is searched first, so tapping it always finds something. */
export async function ideas(db: Db, user: User, c: Constraints, hour: number, hasUsual: boolean) {
  const rows = await cityRows(db, user.city);
  const works = async (i: Idea) => (await searchRestaurants(db, user, c, { ...i.find, limit: 1 }, rows)).total_matches > 0;
  const hinglish: Idea = { text: "Kuch teekha chahiye, 300 se kam", art: user.diet === "nonveg" ? "Chettinad Chicken" : "Mysore Masala Dosa", find: { min_spice: 3, max_price: 300 } };
  const picked = hasUsual ? [{ text: "My usual", art: "Veg Thali" }] : [];
  const seen = new Set<string>();
  for (const i of [...IDEAS[mealAt(hour)].slice(0, 2), hinglish, IDEAS[mealAt(hour)][2], ...ANY_TIME]) {
    if (picked.length >= 4) break;
    if (seen.has(i.art) || !(await works(i))) continue;
    seen.add(i.art);
    picked.push({ text: i.text, art: i.art });
  }
  return hasUsual ? [...picked.slice(1), picked[0]] : picked;
}

/** What to offer next to "spicy" and "mild" when Genie asks. Never something this city cannot make. */
export async function treatFor(db: Db, user: User, c: Constraints) {
  const rows = await cityRows(db, user.city);
  for (const [query, en, hi] of [["dessert", "a dessert", "meetha"], ["biryani", "a biryani", "biryani"]])
    if ((await searchRestaurants(db, user, c, { query, limit: 1 }, rows)).total_matches) return { en, hi };
  return { en: "something quick", hi: "jaldi wala" };
}
