import { ALLERGENS, type Allergen, type Constraints, type Diet, type Dish } from "./types";

/**
 * The guardrails. Everything that puts food in a cart or an order goes through `violations()`.
 * Nothing in here depends on a prompt or a model.
 */

const ALLERGEN_ALIASES: Record<string, Allergen[]> = {
  peanut: ["peanut"], groundnut: ["peanut"], moongfali: ["peanut"], mungfali: ["peanut"],
  "tree nut": ["tree_nut"], cashew: ["tree_nut"], kaju: ["tree_nut"], almond: ["tree_nut"], badam: ["tree_nut"],
  walnut: ["tree_nut"], pistachio: ["tree_nut"], pista: ["tree_nut"], hazelnut: ["tree_nut"], pecan: ["tree_nut"],
  // "nuts" is ambiguous, so take the safer reading: both kinds.
  nut: ["peanut", "tree_nut"],
  dairy: ["dairy"], milk: ["dairy"], lactose: ["dairy"], doodh: ["dairy"], cheese: ["dairy"], paneer: ["dairy"], butter: ["dairy"], ghee: ["dairy"], curd: ["dairy"],
  gluten: ["gluten"], wheat: ["gluten"], maida: ["gluten"], celiac: ["gluten"], coeliac: ["gluten"],
  egg: ["egg"], anda: ["egg"],
  soy: ["soy"], soya: ["soy"], soybean: ["soy"], tofu: ["soy"],
  shellfish: ["shellfish"], prawn: ["shellfish"], shrimp: ["shellfish"], crab: ["shellfish"], lobster: ["shellfish"], crustacean: ["shellfish"], jhinga: ["shellfish"],
  fish: ["fish"], machli: ["fish"],
  seafood: ["fish", "shellfish"],
};
export const ALLERGEN_WORDS = Object.keys(ALLERGEN_ALIASES);

const clean = (s: string) => s.toLowerCase().replace(/[_-]+/g, " ").replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();
const singular = (s: string) => (s.length > 3 && s.endsWith("s") && !s.endsWith("ss") ? s.slice(0, -1) : s);

export function normalizeAllergens(input: string[]): { known: Allergen[]; unknown: string[] } {
  const known = new Set<Allergen>();
  const unknown = new Set<string>();
  for (const raw of input) {
    const c = clean(raw);
    if (!c || c === "none") continue;
    const hit = ALLERGEN_ALIASES[c] ?? ALLERGEN_ALIASES[singular(c)];
    if (hit) hit.forEach((a) => known.add(a));
    else unknown.add(c.slice(0, 40));
  }
  return { known: ALLERGENS.filter((a) => known.has(a)), unknown: [...unknown] };
}

const DIET_ALIASES: Record<string, Diet> = {
  veg: "veg", vegetarian: "veg", "pure veg": "veg", vegan: "veg", jain: "jain",
  egg: "eggetarian", eggetarian: "eggetarian", eggitarian: "eggetarian", ovo: "eggetarian",
  nonveg: "nonveg", "non veg": "nonveg", "non vegetarian": "nonveg", nonvegetarian: "nonveg", any: "nonveg",
};
export const normalizeDiet = (raw: string): Diet | null => DIET_ALIASES[clean(raw)] ?? null;

const STRICTNESS: Record<Diet, number> = { nonveg: 0, eggetarian: 1, veg: 2, jain: 3 };
/** Something said in chat may tighten a profile. It can never loosen one. */
export const stricterDiet = (a: Diet, b: Diet | null | undefined): Diet => (b && STRICTNESS[b] > STRICTNESS[a] ? b : a);

/**
 * Second opinion on the labels. The dataset never labels fish (Fish Fry has `allergens: []`) or the wheat
 * puris in Bhel Puri, so trusting labels alone would serve fish to someone with a fish allergy.
 * This only ever ADDS allergens to what the label says.
 */
const NAME_IMPLIES: [RegExp, Allergen][] = [
  [/\bfish\b|pomfret|surmai/i, "fish"],
  [/prawn|shrimp|crab|lobster/i, "shellfish"],
  [/\begg\b|omelette/i, "egg"],
  [/peanut|groundnut|kung pao/i, "peanut"],
  [/paneer|\bbutter\b|makhani|lassi|rasmalai|custard|kheer|cheese/i, "dairy"],
  [/kaju|cashew|badam|almond|pista/i, "tree_nut"],
  [/noodle|\bpuri\b|\bpav\b|paratha|naan|\broti\b|bhature|\brava\b|brownie/i, "gluten"],
  [/\bsoya?\b|tofu|manchurian|schezwan|hakka/i, "soy"],
];
const NAME_IMPLIES_MEAT = /chicken|mutton|\bfish\b|prawn|crab|lamb|keema|rogan josh/i;

export function effectiveAllergens(dish: Pick<Dish, "name" | "allergens">): Allergen[] {
  const all = new Set<string>(dish.allergens);
  for (const [re, a] of NAME_IMPLIES) if (re.test(dish.name)) all.add(a);
  return ALLERGENS.filter((a) => all.has(a));
}

export interface Violation {
  code: "ALLERGEN_BLOCKED" | "DIET_BLOCKED";
  reason: string;
}

export function violations(dish: Dish, c: Constraints): Violation[] {
  const out: Violation[] = [];
  const has = effectiveAllergens(dish);
  for (const a of c.allergens) if (has.includes(a)) out.push({ code: "ALLERGEN_BLOCKED", reason: `contains ${a.replace("_", " ")}` });
  for (const o of c.other_allergens) if (clean(dish.name).includes(o)) out.push({ code: "ALLERGEN_BLOCKED", reason: `name mentions ${o}` });

  const meat = dish.veg_type === "nonveg" || NAME_IMPLIES_MEAT.test(dish.name) || has.includes("fish") || has.includes("shellfish");
  const egg = dish.veg_type === "egg" || has.includes("egg");
  if (c.diet !== "nonveg" && meat) out.push({ code: "DIET_BLOCKED", reason: `non-vegetarian, and the diet is ${c.diet}` });
  else if ((c.diet === "veg" || c.diet === "jain") && egg) out.push({ code: "DIET_BLOCKED", reason: `contains egg, and the diet is ${c.diet}` });
  else if (c.diet === "jain" && !dish.jain_friendly) out.push({ code: "DIET_BLOCKED", reason: "not Jain-friendly" });
  return out;
}

/**
 * Text written by restaurants or other people is data. Descriptions never leave the server: tools return
 * a line built from structured fields instead. Names have to be shown, so they are cut down to a plain label.
 */
export const aboutRestaurant = (r: { cuisine: string; city: string }) => `${r.cuisine} restaurant in ${r.city}`;
export const plainLabel = (s: string, max = 60) => s.replace(/[^\p{L}\p{M}\p{N} ()&'.,/-]/gu, "").replace(/\s+/g, " ").trim().slice(0, max);
