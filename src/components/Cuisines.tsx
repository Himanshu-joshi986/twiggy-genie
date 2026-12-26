"use client";
import type { SearchData } from "./api";
import { DishArt } from "./DishArt";
import { Icon } from "./ui";

const SIGNATURE: Record<string, string> = { "South Indian": "Masala Dosa", "North Indian": "Paneer Butter Masala", Chinese: "Veg Hakka Noodles", Biryani: "Veg Dum Biryani", "Street Food": "Pav Bhaji", Healthy: "Sprouts Chaat", Seafood: "Prawn Curry", Desserts: "Gulab Jamun" };

/** All eight cuisines, always. The plate is a dish this user can order, so a vegetarian never sees prawns on theirs. */
export function CuisineTiles({ cuisines, chosen, onPick }: { cuisines?: SearchData["cuisines"]; chosen: string[]; onPick: (name: string) => void }) {
  return (
    <div className="grid grid-cols-4 gap-2 sm:gap-3 xl:grid-cols-8" role="group" aria-label="Cuisines">
      {!cuisines && Array.from({ length: 8 }, (_, n) => <span key={n} aria-hidden className="pulse-dot h-24 rounded-2xl sm:h-32 bg-line" />)}
      {cuisines?.map((c) => {
        const on = chosen.includes(c.name);
        return (
          <button key={c.name} aria-pressed={on} onClick={() => onPick(c.name)} className="tile group">
            {on && <span className="pop-in absolute right-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-leaf text-leaf-ink"><Icon name="check" className="size-3.5" /></span>}
            <DishArt name={c.dish ?? SIGNATURE[c.name]} className={`size-11 transition-transform duration-200 group-hover:-rotate-6 group-hover:scale-110 sm:size-16 ${c.here ? "" : "opacity-55"}`} />
            <span className="mt-1 text-[0.8125rem] font-semibold leading-tight tracking-tight sm:mt-1.5 sm:text-sm">{c.name}</span>
            <span className="mt-0.5 text-xs leading-tight text-muted">{c.here ? `${c.here} dishes` : c.sold_here ? "Not for you" : c.cities[0]}</span>
          </button>
        );
      })}
    </div>
  );
}
