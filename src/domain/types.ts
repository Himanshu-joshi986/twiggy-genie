export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

export const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "egg", "soy", "shellfish", "fish"] as const;
export type Allergen = (typeof ALLERGENS)[number];

export interface User {
  id: string;
  email: string | null;
  name: string;
  diet: Diet;
  allergens: Allergen[];
  /** Allergens the dataset has no labels for (e.g. sesame). We warn, because we cannot verify them. */
  other_allergens: string[];
  /** Usual spend per order. Null means the user never set one, so it is not enforced. */
  budget: number | null;
  city: string;
  address_line: string;
  lat: number;
  lng: number;
  is_test: boolean;
}

export interface Restaurant {
  id: string; name: string; city: string; cuisine: string; description: string;
  lat: number; lng: number; rating: number; open_hours: string; is_open: boolean; price_band: number;
}

export interface Dish {
  id: string; restaurant_id: string; name: string; veg_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean;
  spice_level: number; allergens: string[]; price: number; prep_minutes: number; rating: number;
}

/** What a user will and will not eat right now: their profile plus anything stricter they said in chat. */
export interface Constraints {
  diet: Diet;
  allergens: Allergen[];
  other_allergens: string[];
}
