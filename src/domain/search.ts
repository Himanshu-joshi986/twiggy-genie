import type { Db } from "../lib/db";
import { aboutRestaurant, effectiveAllergens, plainLabel, violations } from "./constraints";
import { DomainError } from "./errors";
import { CITIES, distanceKm, LOCALITIES, travelMinutes } from "./geo";
import type { Constraints, Dish, Restaurant, User } from "./types";

export const CUISINES = ["South Indian", "North Indian", "Chinese", "Biryani", "Street Food", "Healthy", "Seafood", "Desserts"] as const;

export interface SearchInput {
  query?: string;
  cuisine?: string;
  /** Browse only: dishes from any of these. */
  cuisines?: string[];
  /** Browse only: one matching word is enough, so "seafood biryani" finds both kinds. */
  any_word?: boolean;
  /** Browse only: lead with different dishes, not three sizes of one. */
  variety?: boolean;
  veg_only?: boolean;
  max_price?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  min_spice?: number;
  max_spice?: number;
  include_closed?: boolean;
  sort?: "best" | "price" | "eta" | "rating";
  limit?: number;
}

const STOP = new Set(
  ("a an the some something anything any food dish meal order get me i want need would like please for with and of in from to my " +
    "lunch dinner breakfast tonight today now good nice best tasty late night evening morning afternoon noon comfort comforting warm cozy cosy filling hearty special romantic kuch khana chahiye mujhe").split(" "),
);
/** Everyday words that name a cuisine in this catalogue. */
const CUISINE_WORDS: Record<string, string> = {
  dessert: "Desserts", sweet: "Desserts", mithai: "Desserts", chinese: "Chinese", healthy: "Healthy", light: "Healthy", salad: "Healthy",
  snack: "Street Food", chaat: "Street Food", "street food": "Street Food", seafood: "Seafood", "south indian": "South Indian", "north indian": "North Indian",
};
const singular = (t: string) => (t.length > 3 && t.endsWith("s") && !t.endsWith("ss") ? t.slice(0, -1) : t);
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean).map(singular);

export function parseQuery(raw: string | undefined) {
  let text = ` ${norm(raw ?? "").join(" ")} `;
  let cuisine: string | undefined;
  let minSpice: number | undefined;
  let maxSpice: number | undefined;
  if (/ (spicy|teekha|tikha|hot) /.test(text)) { minSpice = 3; text = text.replace(/ (spicy|teekha|tikha|hot) /g, " "); }
  if (/ (mild|non spicy|less spicy) /.test(text)) { maxSpice = 1; minSpice = undefined; text = text.replace(/ (mild|non|less) /g, " "); }
  // "chinese food" is a cuisine filter; "chilli paneer" is a dish. Only lift the word if it is all that was asked for.
  const words = text.trim().split(" ").filter((t) => t && !STOP.has(t));
  const joined = words.join(" ");
  const named = new Set(words.map((w) => CUISINE_WORDS[w])); // "chaat snack" and "sweet dessert" name one cuisine twice
  const only = CUISINE_WORDS[joined] ?? (named.size === 1 ? [...named][0] : undefined);
  if (only) { cuisine = only; return { tokens: [] as string[], cuisine, minSpice, maxSpice }; }
  return { tokens: words, cuisine, minSpice, maxSpice };
}

export function resolveCuisine(raw?: string): string | undefined {
  if (!raw?.trim()) return undefined;
  const key = norm(raw).join(" ");
  const hit = CUISINES.find((c) => norm(c).join(" ") === key) ?? CUISINE_WORDS[key];
  if (!hit) throw new DomainError("INVALID_INPUT", `Unknown cuisine "${plainLabel(raw)}". Choose one of: ${CUISINES.join(", ")}. For a dish name, use "query".`);
  return hit;
}

/* ---------- what the words in a query mean ---------- */

/** When a city has no kitchen for a cuisine, these come closest to it. */
const SIMILAR: Record<string, string[]> = {
  Biryani: ["North Indian", "Chinese"], Seafood: ["Biryani", "North Indian"], "North Indian": ["Biryani", "Street Food"], "South Indian": ["Healthy", "Street Food"],
  Chinese: ["Street Food"], "Street Food": ["South Indian", "Chinese"], Healthy: ["South Indian"], Desserts: ["Healthy"],
};
interface Words { dish: Set<string>; food: Set<string>; all: Set<string>; cuisinesOf: Map<string, Set<string>> }
let words: Promise<Words> | undefined;
/** Words the catalogue uses. The dataset is fixed while the app runs, so this is read once. */
const loadWords = (db: Db) => (words ??= (async () => {
  const names = async (sql: string) => new Set((await db.query<{ n: string }>(sql)).rows.flatMap((r) => norm(r.n.replace(/\(.*?\)/g, ""))));
  const [dish, cuisine, restaurant, made] = await Promise.all([
    names("select distinct name n from dishes"), names("select distinct cuisine n from restaurants"), names("select name n from restaurants"),
    db.query<{ n: string; cuisine: string }>("select distinct d.name n, r.cuisine from dishes d join restaurants r on r.id = d.restaurant_id"),
  ]);
  const cuisinesOf = new Map<string, Set<string>>();
  for (const x of made.rows) for (const w of norm(x.n.replace(/\(.*?\)/g, ""))) cuisinesOf.set(w, (cuisinesOf.get(w) ?? new Set()).add(x.cuisine));
  const food = new Set([...dish, ...cuisine]);
  return { dish, food, cuisinesOf, all: new Set([...food, ...restaurant, ...Object.keys(CUISINE_WORDS)]) };
})().catch((e) => { words = undefined; throw e; }));

/** True if one edit (add, drop, change, or swap two neighbours) turns a into b. */
function oneEditApart(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x.length > 1 && x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
const REAL_WORDS = new Set("friend price better great water party place there where please spice night late right might sight tight fight eight weight whole while white table chair child children world would could should think thing order other mother father brother sister".split(" "));
/** "chiken" is chicken. Short words and ordinary English words are left alone. */
export const fixTypo = (t: string, food: Iterable<string>) => (t.length < 5 || REAL_WORDS.has(singular(t)) ? undefined : [...food].find((w) => w.length > 4 && oneEditApart(t, w)));

interface Row { dish: Dish; restaurant: Restaurant; eta: number; travel: number; score: number; exact: boolean }

export function dishView(d: Dish, c: Constraints, travel: number) {
  const v = violations(d, c);
  return {
    dish_id: d.id,
    name: plainLabel(d.name),
    price: d.price,
    veg_type: d.veg_type,
    jain_friendly: d.jain_friendly,
    spice_level: d.spice_level,
    allergens: effectiveAllergens(d) as string[],
    rating: d.rating,
    prep_minutes: d.prep_minutes,
    eta_minutes: d.prep_minutes + travel,
    allowed: v.length === 0,
    blocked_reasons: v.map((x) => x.reason),
  };
}

export function restaurantView(r: Restaurant, user: User) {
  return {
    restaurant_id: r.id,
    name: plainLabel(r.name),
    cuisine: r.cuisine,
    city: r.city,
    about: aboutRestaurant(r),
    rating: r.rating,
    price_band: r.price_band,
    is_open: r.is_open,
    open_hours: r.open_hours,
    distance_km: Math.round(distanceKm(user, r) * 10) / 10,
    travel_minutes: travelMinutes(r, user),
  };
}

type CityRow = { dish: Dish; restaurant: Restaurant };
export async function cityRows(db: Db, city: string) {
  const [r, d] = await Promise.all([
    db.query<Restaurant>("select * from restaurants where city = $1", [city]),
    db.query<Dish>("select d.* from dishes d join restaurants r on r.id = d.restaurant_id where r.city = $1", [city]),
  ]);
  const byId = new Map(r.rows.map((x) => [x.id, x]));
  return d.rows.map((dish) => ({ dish, restaurant: byId.get(dish.restaurant_id)! }));
}

function group(rows: Row[], user: User, c: Constraints, limit: number, variety = false) {
  const byR = new Map<string, Row[]>();
  for (const x of rows) byR.set(x.restaurant.id, [...(byR.get(x.restaurant.id) ?? []), x]);
  const plain = (x: Row) => x.dish.name.replace(/ \((?:Regular|Large|Special|Combo)\)$/, "");
  const mixed = (list: Row[]) => {
    const firsts = list.filter((x, i) => list.findIndex((y) => plain(y) === plain(x)) === i);
    return [...firsts, ...list.filter((x) => !firsts.includes(x))];
  };
  return [...byR.values()].slice(0, limit).map((all) => (variety ? mixed(all) : all)).map((list) => ({
    ...restaurantView(list[0].restaurant, user),
    dishes: list.slice(0, 4).map((x) => dishView(x.dish, c, x.travel)),
  }));
}

/**
 * Finds dishes this user can actually eat, grouped by restaurant. When nothing matches exactly, `results` stays
 * empty and close options go in `alternatives` with what was relaxed, so an agent cannot pass one off as a match.
 */
export async function searchCity(db: Db, user: User, c: Constraints, input: SearchInput, rows?: CityRow[]) {
  const known = await loadWords(db);
  const readAs: string[] = [];
  const q = parseQuery(norm(input.query ?? "").map((t) => {
    const fixed = known.all.has(t) || STOP.has(t) ? undefined : fixTypo(t, known.food);
    if (fixed) readAs.push(`"${t}" as "${fixed}"`);
    return fixed ?? t;
  }).join(" "));
  // "biryani" asks for a dish, and Rasmalai from "Biryani Express" is not one. "Biryani Express 31" names the place.
  const namesPlace = q.tokens.some((t) => known.all.has(t) && !known.food.has(t)) || q.tokens.some((t) => /^\d+$/.test(t));
  const named = resolveCuisine(input.cuisine) ?? q.cuisine;
  const cuisines = input.cuisines?.length ? input.cuisines.map((x) => resolveCuisine(x)!) : named ? [named] : [];
  const minSpice = input.min_spice ?? q.minSpice;
  const maxSpice = input.max_spice ?? q.maxSpice;
  const limit = Math.min(input.limit ?? 5, 20);

  const all: Row[] = (rows ?? (await cityRows(db, user.city))).map(({ dish, restaurant }) => {
    const travel = travelMinutes(restaurant, user);
    const inDish = new Set(norm(dish.name));
    const around = new Set([...norm(restaurant.name), ...norm(restaurant.cuisine)]);
    const hits = q.tokens.filter((t) => inDish.has(t) || (around.has(t) && (namesPlace || !known.dish.has(t)))).length;
    return { dish, restaurant, travel, eta: dish.prep_minutes + travel, score: q.tokens.length ? hits / q.tokens.length : 1, exact: input.any_word ? hits > 0 || !q.tokens.length : hits === q.tokens.length };
  });

  const spiceOk = (x: Row) => (minSpice === undefined || x.dish.spice_level >= minSpice) && (maxSpice === undefined || x.dish.spice_level <= maxSpice);
  const priceOk = (x: Row) => input.max_price === undefined || x.dish.price <= input.max_price;
  const etaOk = (x: Row) => input.max_eta_minutes === undefined || x.eta <= input.max_eta_minutes;
  const kindOk = (x: Row) =>
    (!cuisines.length || cuisines.includes(x.restaurant.cuisine)) && (!input.veg_only || x.dish.veg_type === "veg") && (!input.min_rating || x.restaurant.rating >= input.min_rating);
  const safe = (x: Row) => violations(x.dish, c).length === 0;
  const open = (x: Row) => x.restaurant.is_open || !!input.include_closed;

  const order = (rows: Row[], like?: { cuisines: Set<string>; spice: number }) => {
    const closeness = (x: Row) => x.score * 3 + (like?.cuisines.has(x.restaurant.cuisine) ? 1 : 0) - (like ? Math.abs(x.dish.spice_level - like.spice) * 0.2 : 0);
    const best = (x: Row) => closeness(x) + x.dish.rating / 5 + x.restaurant.rating / 10 - x.eta / 120;
    return [...rows].sort((a, b) =>
      input.sort === "price" ? a.dish.price - b.dish.price || best(b) - best(a)
      : input.sort === "eta" ? a.eta - b.eta || best(b) - best(a)
      : input.sort === "rating" ? b.dish.rating - a.dish.rating || best(b) - best(a)
      : best(b) - best(a));
  };

  const asked = all.filter((x) => x.exact && kindOk(x) && spiceOk(x));
  const matches = asked.filter((x) => safe(x) && open(x) && priceOk(x) && etaOk(x));
  const blocked = asked.filter((x) => !safe(x) && priceOk(x) && etaOk(x));
  const reasons = [...new Set(blocked.flatMap((x) => violations(x.dish, c).map((v) => v.reason)))];
  const closed = [...new Set(asked.filter((x) => !x.restaurant.is_open).map((x) => plainLabel(x.restaurant.name)))];

  let alternatives: ReturnType<typeof group> = [];
  let relaxed: string[] = [];
  if (!matches.length) {
    const pool = all.filter((x) => safe(x) && x.restaurant.is_open);
    // Similar means: same cuisine as what they asked for, and a similar spice level. If this city has none of it, the nearest cuisines.
    const wanted = cuisines.length ? cuisines : q.tokens.flatMap((t) => [...(known.cuisinesOf.get(t) ?? [])]);
    const like = asked.length
      ? { cuisines: new Set(asked.map((x) => x.restaurant.cuisine)), spice: asked.reduce((s, x) => s + x.dish.spice_level, 0) / asked.length }
      : wanted.length ? { cuisines: new Set([...wanted, ...wanted.flatMap((x) => SIMILAR[x] ?? [])]), spice: 2 } : undefined;
    const attempts: [string[], (x: Row) => boolean][] = [
      [["delivery time"], (x) => x.exact && kindOk(x) && spiceOk(x) && priceOk(x)],
      [["dish"], (x) => x.score > 0 && spiceOk(x) && priceOk(x) && etaOk(x)],
      [["price"], (x) => x.exact && kindOk(x) && spiceOk(x)],
      [["dish", "cuisine"], (x) => spiceOk(x) && priceOk(x) && etaOk(x)],
      [["dish", "cuisine", "delivery time"], (x) => spiceOk(x) && priceOk(x)],
      [["dish", "cuisine", "delivery time", "spice", "price"], () => true],
    ];
    for (const [what, test] of attempts) {
      const rows = pool.filter(test);
      if (!rows.length) continue;
      alternatives = group(order(rows, like), user, c, Math.min(limit, 4), input.variety);
      relaxed = what;
      break;
    }
  }

  const note = (readAs.length ? `Read ${readAs.join(" and ")}. ` : "") + (matches.length
    ? "Every dish listed fits this user's diet and allergies. Prices are final: no delivery fee or tax is added."
    : blocked.length
      ? `What was asked for exists but is unsafe for this user (${reasons.join("; ")}). Say so, and offer the alternatives.`
      : "Nothing matches exactly. Say so, and offer the alternatives as alternatives, not as a match.");
  const view = {
    city: user.city,
    total_matches: matches.length,
    results: group(order(matches), user, c, limit, input.variety),
    alternatives,
    alternatives_relaxed: relaxed,
    blocked_for_user: { count: blocked.length, reasons },
    closed_restaurants: closed.slice(0, 5),
    note,
  };
  /** `sold_here` is false if no kitchen in the city makes it, which is different from "too expensive" or "not safe". */
  return { view, sold_here: asked.length > 0, words: q.tokens };
}

/** The same search in every other city, delivered to its centre. Cities with nothing this user can eat are left out. */
export async function searchElsewhere(db: Db, user: User, c: Constraints, input: SearchInput) {
  const found = await Promise.all(CITIES.filter((x) => x !== user.city).map(async (city) => (await searchCity(db, { ...user, city, lat: LOCALITIES[city][0].lat, lng: LOCALITIES[city][0].lng }, c, input)).view));
  return found.filter((x) => x.total_matches).sort((a, b) => b.total_matches - a.total_matches);
}

/** What assistants and Genie use. If no kitchen in the city makes it, `other_cities` says where it is made. */
export async function searchRestaurants(db: Db, user: User, c: Constraints, input: SearchInput) {
  const { view, sold_here } = await searchCity(db, user, c, input);
  const other_cities = sold_here || view.total_matches ? [] : (await searchElsewhere(db, user, c, { ...input, max_eta_minutes: undefined, limit: 1 })).map((x) => x.city);
  return { ...view, other_cities, note: other_cities.length ? `${view.note} No kitchen in ${user.city} makes it. It is made in ${other_cities.join(", ")}, but Twiggy only delivers within ${user.city} unless the user changes their address.` : view.note };
}

export async function getMenu(db: Db, user: User, c: Constraints, restaurantId: string, onlyAllowed = false) {
  // Assistants often send the name they just read out instead of the id. A full name is unique enough within one city.
  const { rows } = await db.query<Restaurant>("select * from restaurants where id = upper($1) or (lower(name) = lower($1) and city = $2) order by id limit 1", [restaurantId.trim(), user.city]);
  if (!rows[0]) throw new DomainError("NOT_FOUND", `There is no restaurant "${plainLabel(restaurantId)}" in ${user.city}. Find one with search_restaurants, which also offers alternatives.`);
  const dishes = await db.query<Dish>("select * from dishes where restaurant_id = $1 order by id", [rows[0].id]);
  const travel = travelMinutes(rows[0], user);
  const views = dishes.rows.map((d) => dishView(d, c, travel));
  return {
    restaurant: restaurantView(rows[0], user),
    dishes: onlyAllowed ? views.filter((d) => d.allowed) : views,
    blocked_count: views.filter((d) => !d.allowed).length,
  };
}
