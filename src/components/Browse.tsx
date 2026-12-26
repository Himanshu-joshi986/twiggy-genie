"use client";
import { useEffect, useState } from "react";
import { allergenLabel, api, messageOf, rupees, type MenuData, type SearchData } from "./api";
import { DishArt } from "./DishArt";
import { useShop } from "./shop";
import { Dialog, ErrorNote, Icon, Spice, VegMark } from "./ui";

const CUISINES = ["South Indian", "North Indian", "Chinese", "Biryani", "Street Food", "Healthy", "Seafood", "Desserts"];
const SIGNATURE: Record<string, string> = { "South Indian": "Masala Dosa", "North Indian": "Paneer Butter Masala", Chinese: "Veg Hakka Noodles", Biryani: "Veg Dum Biryani", "Street Food": "Pav Bhaji", Healthy: "Sprouts Chaat", Seafood: "Prawn Curry", Desserts: "Gulab Jamun" };
type Found = SearchData["results"][number];

export function Browse() {
  const { cart, add } = useShop();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [price, setPrice] = useState(0);
  const [eta, setEta] = useState(0);
  const [spicy, setSpicy] = useState(false);
  const [sort, setSort] = useState("best");
  const [data, setData] = useState<SearchData | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const limits = JSON.stringify(cart?.avoiding);

  useEffect(() => { const t = setTimeout(() => setQuery(text.trim()), 300); return () => clearTimeout(t); }, [text]);
  useEffect(() => {
    const p = new URLSearchParams({ limit: "20", sort });
    if (query) p.set("query", query);
    if (cuisine) p.set("cuisine", cuisine);
    if (price) p.set("max_price", String(price));
    if (eta) p.set("max_eta_minutes", String(eta));
    if (spicy) p.set("min_spice", "3");
    let current = true;
    api<SearchData>(`/api/restaurants?${p}`).then((d) => { if (current) { setData(d); setError(""); } }, (e) => { if (current) setError(messageOf(e)); });
    return () => { current = false; };
  }, [query, cuisine, price, eta, spicy, sort, limits]);

  const list = data ? (data.results.length ? data.results : data.alternatives) : [];
  return (
    <div className="relative h-full overflow-y-auto px-4 py-6">
      <div className="mx-auto max-w-4xl">
        <h1 className="font-display text-3xl font-extrabold">What&apos;s cooking near you</h1>
        <p className="mt-1 text-muted">Only dishes you can eat are listed. Open a menu to see what was left out, and why.</p>
        <div className="relative mt-5"><Icon name="browse" className="pointer-events-none absolute left-3 top-3 size-5 text-muted" /><input type="search" value={text} onChange={(e) => setText(e.target.value)} aria-label="Search dishes and restaurants" placeholder="Search a dish or restaurant" className="field pl-11" /></div>
        <div className="scroll-row mt-3 pb-2" role="group" aria-label="Cuisine">
          {CUISINES.map((c) => <button key={c} aria-pressed={cuisine === c} onClick={() => setCuisine(cuisine === c ? "" : c)} className="chip py-1 pl-1.5"><DishArt name={SIGNATURE[c]} className="size-9" />{c}</button>)}
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <button aria-pressed={price === 250} className="chip" onClick={() => setPrice(price ? 0 : 250)}>Under ₹250</button>
          <button aria-pressed={eta === 30} className="chip" onClick={() => setEta(eta ? 0 : 30)}>Within 30 min</button>
          <button aria-pressed={spicy} className="chip" onClick={() => setSpicy(!spicy)}>Spicy</button>
          <label className="ml-auto flex items-center gap-2 text-sm text-muted">Sort by<select value={sort} onChange={(e) => setSort(e.target.value)} className="field w-auto"><option value="best">Best match</option><option value="eta">Fastest</option><option value="price">Lowest price</option><option value="rating">Rating</option></select></label>
        </div>

        {error && <div className="mt-5"><ErrorNote>{error}</ErrorNote></div>}
        {data && !data.results.length && <p role="status" className="mt-5 rounded-xl bg-marigold-soft px-4 py-3">{data.blocked_for_user.count ? `Every match ${data.blocked_for_user.reasons.join(" or ")}, so none is safe for you.` : "Nothing matches all of that."}{list.length > 0 && " These come close:"}</p>}
        {!data && !error && <div aria-hidden className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">{[1, 2, 3, 4].map((n) => <div key={n} className="pulse-dot h-52 rounded-2xl bg-line" />)}</div>}
        <ul className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {list.map((r) => <li key={r.restaurant_id}><RestaurantCard r={r} onOpen={() => setOpen(r.restaurant_id)} onAdd={(d) => add([d])} /></li>)}
        </ul>
      </div>
      {open && <Menu id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function RestaurantCard({ r, onOpen, onAdd }: { r: Found; onOpen: () => void; onAdd: (d: Found["dishes"][number]) => void }) {
  return (
    <article className="flex h-full flex-col rounded-2xl border border-line bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="font-display text-lg font-bold leading-tight">{r.name}</h2><p className="text-sm text-muted">{r.cuisine}, {r.distance_km} km away</p></div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-leaf-soft px-2 py-1 text-sm font-semibold"><Icon name="star" className="size-4 fill-marigold text-marigold" />{r.rating}</span>
      </div>
      <ul className="mt-3 flex-1 divide-y divide-line">
        {r.dishes.slice(0, 3).map((d) => (
          <li key={d.dish_id} className="flex items-center gap-3 py-2">
            <DishArt name={d.name} className="size-12" />
            <div className="min-w-0 flex-1 text-sm"><p className="truncate font-medium" title={d.name}>{d.name}</p><p className="flex items-center gap-2 text-muted">{rupees(d.price)}<span>{d.eta_minutes} min</span></p></div>
            <button className="btn-quiet px-3" onClick={() => onAdd(d)}>Add<span className="sr-only"> {d.name}</span></button>
          </li>
        ))}
      </ul>
      <button className="mt-2 min-h-10 text-left text-sm font-semibold text-leaf hover:underline" onClick={onOpen}>See the full menu</button>
    </article>
  );
}

function Menu({ id, onClose }: { id: string; onClose: () => void }) {
  const { cart, setCart, add, toast } = useShop();
  const [menu, setMenu] = useState<MenuData | null>(null);
  useEffect(() => { api<MenuData>(`/api/restaurants/${id}/menu`).then(setMenu, (e) => { toast(messageOf(e), true); onClose(); }); }, [id, onClose, toast]);
  const inCart = (d: string) => cart?.items.find((i) => i.dish_id === d && !i.added_by)?.quantity ?? 0;
  const set = (dish_id: string, quantity: number) => api<NonNullable<typeof cart>>("/api/cart/items", "PATCH", { dish_id, quantity }).then(setCart, (e) => toast(messageOf(e), true));
  const yes = menu?.dishes.filter((d) => d.allowed) ?? [];
  const no = menu?.dishes.filter((d) => !d.allowed) ?? [];
  return (
    <Dialog title={menu?.restaurant.name ?? "Menu"} onClose={onClose} wide>
      {!menu ? <div aria-hidden className="pulse-dot h-72 rounded-2xl bg-line" /> : (
        <>
          <p className="text-muted">{menu.restaurant.cuisine}, rated {menu.restaurant.rating}, {menu.restaurant.travel_minutes} min ride to you</p>
          {!menu.restaurant.is_open && <div className="mt-3"><ErrorNote>This restaurant is closed right now and cannot take orders.</ErrorNote></div>}
          <ul className="mt-3 divide-y divide-line">
            {yes.map((d) => (
              <li key={d.dish_id} className="flex items-center gap-3 py-3">
                <DishArt name={d.name} className="size-14 sm:size-16" />
                <div className="min-w-0 flex-1">
                  <p className="flex items-start gap-1.5 font-medium leading-snug"><span className="pt-1"><VegMark type={d.veg_type} /></span>{d.name}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm text-muted"><span className="font-semibold text-ink">{rupees(d.price)}</span><span>{d.eta_minutes} min</span><Spice level={d.spice_level} /></p>
                  {d.allergens.length > 0 && <p className="text-sm text-muted">Has {d.allergens.map(allergenLabel).join(", ")}</p>}
                </div>
                {inCart(d.dish_id) ? (
                  <div className="inline-flex items-center rounded-xl bg-leaf text-leaf-ink"><button aria-label={`One less ${d.name}`} className="size-11" onClick={() => set(d.dish_id, inCart(d.dish_id) - 1)}>−</button><span className="w-5 text-center font-semibold tabular-nums">{inCart(d.dish_id)}</span><button aria-label={`One more ${d.name}`} className="size-11" onClick={() => set(d.dish_id, inCart(d.dish_id) + 1)}>+</button></div>
                ) : <button className="btn-quiet" disabled={!menu.restaurant.is_open} onClick={() => { void add([d]); }}>Add<span className="sr-only"> {d.name}</span></button>}
              </li>
            ))}
          </ul>
          {!yes.length && <p className="py-4">Nothing on this menu is safe for you.</p>}
          {no.length > 0 && (
            <details className="mt-3 rounded-2xl border border-line bg-card p-4">
              <summary className="font-semibold">{no.length} {no.length === 1 ? "dish is" : "dishes are"} not for you</summary>
              <ul className="mt-2 space-y-2 text-sm">{no.map((d) => <li key={d.dish_id} className="flex items-center gap-3"><DishArt name={d.name} className="size-9 opacity-50 grayscale" /><span className="flex-1">{d.name}</span><span className="text-right text-chilli">{d.blocked_reasons.join(", ")}</span></li>)}</ul>
            </details>
          )}
        </>
      )}
    </Dialog>
  );
}
