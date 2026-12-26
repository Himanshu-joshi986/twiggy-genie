import type { Db } from "../lib/db";
import { cityRows, CUISINES, searchCity, searchElsewhere, type SearchInput } from "./search";
import type { Constraints, User } from "./types";

/**
 * Search for the Browse page. No city in the dataset has every cuisine (Bengaluru has no biryani kitchen, Chennai has
 * no desserts), so this also says what to show instead of an empty page: each word on its own, or another city.
 */
export async function browse(db: Db, user: User, c: Constraints, input: SearchInput) {
  const rows = await cityRows(db, user.city);
  const look = async (i: SearchInput) => searchCity(db, user, c, { ...i, variety: true }, rows);
  const count = async (i: SearchInput) => (await look({ ...i, limit: 1 })).view.total_matches;
  const [found, made, cheap, quick, spicy, places] = await Promise.all([
    look(input),
    Promise.all(CUISINES.map(async (name) => {
      const { view } = await look({ cuisine: name, limit: 1 });
      return { name: name as string, here: view.total_matches, dish: view.results[0]?.dishes[0].name ?? null };
    })),
    count({ ...input, max_price: 250 }), count({ ...input, max_eta_minutes: 30 }), count({ ...input, min_spice: 3 }),
    db.query<{ cuisine: string; city: string }>("select cuisine, city from restaurants where is_open group by cuisine, city order by count(*) desc, city"),
  ]);
  const open = (cuisine: string) => places.rows.filter((p) => p.cuisine === cuisine).map((p) => p.city);
  /** `sold_here` means a kitchen in this city cooks it and is open. If `here` is still 0, none of it is safe for this user. */
  const tiles = made.map((t) => ({ ...t, sold_here: open(t.name).includes(user.city), cities: open(t.name).filter((x) => x !== user.city) }));
  const chosen = input.cuisines ?? (input.cuisine ? [input.cuisine] : []);
  const away = tiles.filter((t) => !t.sold_here && chosen.includes(t.name)).map((t) => t.name);

  // "seafood biryani" is not a dish, but there is seafood and there is biryani.
  const apart = !found.view.total_matches && !found.sold_here && found.words.length > 1 && !found.words.some((w) => /\d/.test(w))
    ? (await Promise.all(found.words.map(async (word) => ({ word, ...(await look({ ...input, query: word, limit: 4 })) })))).filter((x) => x.sold_here) : [];

  const shut = !found.view.total_matches && found.view.closed_restaurants.length > 0;
  const far = { ...input, max_eta_minutes: undefined, limit: 3, variety: true };
  let elsewhere = away.length ? await searchElsewhere(db, user, c, { ...far, query: undefined, cuisine: undefined, cuisines: away })
    : input.query && (!found.sold_here || shut) ? await searchElsewhere(db, user, c, far) : [];
  if (!elsewhere.length && input.query && !found.sold_here && !apart.length) elsewhere = await searchElsewhere(db, user, c, { ...far, any_word: true });

  return {
    ...found.view,
    /** All eight cuisines. `here` is how many dishes this user can order in this city; `cities` is where else it is cooked. */
    cuisines: tiles,
    filters: { cheap, quick, spicy },
    sold_here: found.sold_here,
    apart: apart.map((x) => ({ word: x.word, total: x.view.total_matches, results: x.view.results, blocked: x.view.blocked_for_user })),
    elsewhere: elsewhere.slice(0, 3).map((x) => ({ city: x.city, total: x.total_matches, results: x.results })),
    away,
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
  const works = async (i: Idea) => (await searchCity(db, user, c, { ...i.find, limit: 1 }, rows)).view.total_matches > 0;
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
    if ((await searchCity(db, user, c, { query, limit: 1 }, rows)).view.total_matches) return { en, hi };
  return { en: "something quick", hi: "jaldi wala" };
}
