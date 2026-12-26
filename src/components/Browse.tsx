"use client";
import { useEffect, useState } from "react";
import { CITIES } from "@/domain/geo";
import { allergenLabel, api, messageOf, rupees, type CartData, type MenuData, type SearchData, type User } from "./api";
import { CuisineTiles } from "./Cuisines";
import { DishArt } from "./DishArt";
import { AddButton, DishCard } from "./food";
import { useShop } from "./shop";
import { Dialog, ErrorNote, Icon, Spice, VegMark } from "./ui";

type Found = SearchData["results"][number];
const and = (list: string[]) => (list.length < 2 ? list.join() : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);
const lower = (cuisine: string) => (/Indian|Chinese/.test(cuisine) ? cuisine : cuisine.toLowerCase());
/** "non-vegetarian, and the diet is veg" is written for assistants. The reader knows their own diet. */
const why = (reasons: string[]) => and([...new Set(reasons.map((r) => r.replace(/, and the diet is \w+/, "")))]);
const dishes = (n: number) => `${n} ${n === 1 ? "dish" : "dishes"}`;

export function Browse({ onUser }: { onUser: (u: User) => void }) {
  const { user, cart, setCart, toast, cuisines, setCuisines } = useShop();
  const [moveTo, setMoveTo] = useState<{ city: string; keep: boolean } | null>(null);
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [price, setPrice] = useState(0);
  const [eta, setEta] = useState(0);
  const [spicy, setSpicy] = useState(false);
  const [sort, setSort] = useState("best");
  const [data, setData] = useState<SearchData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const limits = JSON.stringify(cart?.avoiding);
  const picked = cuisines.join(",");

  useEffect(() => { const t = setTimeout(() => setQuery(text.trim()), 300); return () => clearTimeout(t); }, [text]);
  useEffect(() => {
    const p = new URLSearchParams({ limit: "20", sort });
    if (query) p.set("query", query);
    if (picked) p.set("cuisine", picked);
    if (price) p.set("max_price", String(price));
    if (eta) p.set("max_eta_minutes", String(eta));
    if (spicy) p.set("min_spice", "3");
    let current = true;
    setLoading(true);
    api<SearchData>(`/api/restaurants?${p}`).then((d) => { if (current) { setData(d); setError(""); setLoading(false); } }, (e) => { if (current) { setError(messageOf(e)); setLoading(false); } });
    return () => { current = false; };
  }, [query, picked, price, eta, spicy, sort, limits, user.city]);

  const clearFilters = () => { setPrice(0); setEta(0); setSpicy(false); };
  const clear = () => { setText(""); setQuery(""); setCuisines([]); clearFilters(); };
  // Typing searches everything and picking a cuisine starts from its dishes. Combining the two mostly found nothing.
  const type = (t: string) => { setText(t); if (t.trim() && cuisines.length) setCuisines([]); };
  const pick = (name: string) => { setText(""); setQuery(""); setCuisines(cuisines.includes(name) ? cuisines.filter((c) => c !== name) : [...cuisines, name]); };

  async function move({ city, keep }: { city: string; keep: boolean }) {
    setMoveTo(null);
    try {
      if (cart?.items.length) setCart(await api<CartData>("/api/cart", "DELETE"));
      const { diet, name, budget, allergens, other_allergens } = user;
      const { user: u } = await api<{ user: User }>("/api/me", "PUT", { name, diet, budget, city, allergens: [...allergens, ...other_allergens] });
      if (!keep) clear();
      setData(null);
      onUser(u);
      toast(`Now delivering to ${u.address_line}, ${u.city}`);
    } catch (e) { toast(messageOf(e), true); }
  }
  /** `keep` holds on to the search, for "deliver to Chennai" next to Chennai's biryanis. */
  const change = (city: string, keep = false) => (cart?.items.length ? setMoveTo({ city, keep }) : void move({ city, keep }));
  const limited = !!(price || eta || spicy);
  const asked = query ? `“${query}”` : and(cuisines);
  const left = data?.filters;
  const near = data?.results ?? [];
  const cards = (list: Found[]) => <ul className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">{list.map((r) => <li key={r.restaurant_id} className="rise-in"><RestaurantCard r={r} onOpen={() => setOpen(r.restaurant_id)} /></li>)}</ul>;

  return (
    <div className="relative h-full overflow-y-auto">
      <section className="leaf-veins px-4 py-4 text-white sm:py-6">
        <div className="mx-auto max-w-4xl">
          <div className="flex items-center justify-between gap-3">
            <h1 className="font-display text-xl font-extrabold leading-tight sm:text-3xl">What&apos;s cooking in {user.city}</h1>
            <label className="flex items-center gap-2 text-sm"><span className="sr-only sm:not-sr-only">Deliver to</span><select value={user.city} onChange={(e) => change(e.target.value)} className="field w-auto font-semibold">{CITIES.map((c) => <option key={c}>{c}</option>)}</select></label>
          </div>
          <div className="relative mt-3 text-ink sm:mt-4"><Icon name="browse" className="pointer-events-none absolute left-4 top-4 size-5 text-muted" /><input type="search" value={text} onChange={(e) => type(e.target.value)} aria-label="Search dishes and restaurants" placeholder="Search for biryani, dosa, fish fry or a restaurant" className="field min-h-13 pl-12 sm:text-base" /></div>
        </div>
      </section>
      <div className="px-4 py-4 sm:py-5"><div className="mx-auto max-w-4xl">
        <CuisineTiles cuisines={data?.cuisines} chosen={cuisines} onPick={pick} />
        <div className="scroll-row mt-3 items-center !gap-2 pb-1 [scrollbar-width:none] sm:mt-4">
          <button aria-pressed={price === 250} disabled={!price && left?.cheap === 0 && near.length > 0} className="chip" onClick={() => setPrice(price ? 0 : 250)}>Under ₹250</button>
          <button aria-pressed={eta === 30} disabled={!eta && left?.quick === 0 && near.length > 0} className="chip" onClick={() => setEta(eta ? 0 : 30)}>Within 30 min</button>
          <button aria-pressed={spicy} disabled={!spicy && left?.spicy === 0 && near.length > 0} className="chip" onClick={() => setSpicy(!spicy)}>Spicy</button>
          {(limited || asked) && <button className="min-h-10 px-2 text-sm font-semibold text-leaf hover:underline max-sm:order-first" onClick={clear}>Clear all</button>}
          <label className="flex items-center gap-2 text-sm text-muted sm:ml-auto"><span className="sr-only sm:not-sr-only">Sort by</span><select value={sort} onChange={(e) => setSort(e.target.value)} className="field w-auto"><option value="best">Best match</option><option value="eta">Fastest</option><option value="price">Lowest price</option><option value="rating">Rating</option></select></label>
        </div>

        {error && <div className="mt-5"><ErrorNote>{error}</ErrorNote></div>}
        {!data && !error && <div aria-hidden className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">{[1, 2, 3, 4].map((n) => <div key={n} className="pulse-dot h-72 rounded-2xl bg-line" />)}</div>}
        {data && (
          <div className={`transition-opacity ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
            {near.length > 0 && (
              <section className="mt-4 sm:mt-6">
                <h2 className="font-display text-xl font-bold" role="status">{asked ? `${dishes(data.total_matches)} for ${asked}` : `${dishes(data.total_matches)} you can eat`}</h2>
                <p className="text-sm text-muted">{data.blocked_for_user.count ? `${data.blocked_for_user.count} more left out because they are not safe for you: ${why(data.blocked_for_user.reasons)}.` : "All of them fit your diet and allergies."}</p>
                {cards(near)}
              </section>
            )}

            {data.apart.length > 0 && (
              <>
                <Notice>{data.apart.length > 1 ? `No single dish is both ${and(data.apart.map((x) => x.word))}. Here is each one.` : `Nobody here makes ${asked}. This is the closest.`}</Notice>
                {data.apart.map((x) => (
                  <section key={x.word} className="mt-6">
                    <h2 className="font-display text-xl font-bold capitalize">{x.word}</h2>
                    <p className="text-sm text-muted">{x.total ? `${dishes(x.total)} you can eat` : `Not safe for you: ${why(x.blocked.reasons) || "closed right now"}`}</p>
                    {cards(x.results)}
                  </section>
                ))}
              </>
            )}

            {data.elsewhere.length > 0 && (
              <>
                <Notice>{data.away.length ? `No kitchen open in ${user.city} cooks ${and(data.away.map(lower))}.` : `No kitchen open in ${user.city} makes ${asked}.`} These cities do. Change your delivery city to order.</Notice>
                {data.elsewhere.map((x) => (
                  <section key={x.city} className="mt-6" aria-label={x.city}>
                    <div className="flex items-center justify-between gap-2">
                      <div><h2 className="font-display text-xl font-bold">{x.city}</h2><p className="text-sm text-muted">{dishes(x.total)} you can eat</p></div>
                      <button className="btn-main" onClick={() => change(x.city, true)}><Icon name="scooter" />Deliver to {x.city}</button>
                    </div>
                    <div className="scroll-row mt-3 pb-2">{x.results.flatMap((r) => r.dishes.slice(0, 2).map((d) => <DishCard key={d.dish_id} d={d} from={r.name} />))}</div>
                  </section>
                ))}
              </>
            )}

            {!near.length && !data.apart.length && (
              <>
                {!data.elsewhere.length && (
                  <Notice>
                    {data.blocked_for_user.count ? `Every match is unsafe for you: ${why(data.blocked_for_user.reasons)}.` : limited && data.sold_here ? `${asked || "Food"} is cooked here, but not within those filters.` : data.closed_restaurants.length ? `The kitchens that make ${asked || "that"} are closed right now.` : `Nobody on Twiggy makes ${asked || "that"} yet.`}
                    {limited && <button className="ml-2 font-semibold underline underline-offset-2" onClick={clearFilters}>Remove the filters</button>}
                  </Notice>
                )}
                {data.alternatives.length > 0 && <section className="mt-6"><h2 className="font-display text-xl font-bold">{data.elsewhere.length ? `Or have this in ${user.city} now` : "These come close"}</h2>{cards(data.alternatives)}</section>}
              </>
            )}
          </div>
        )}
      </div></div>
      {moveTo && (
        <Dialog title={`Deliver to ${moveTo.city}?`} onClose={() => setMoveTo(null)}>
          <p>{cart?.restaurant?.name} is in {user.city} and cannot deliver there, so your cart will be emptied.</p>
          <div className="mt-5 flex justify-end gap-2"><button className="btn-quiet" onClick={() => setMoveTo(null)}>Stay in {user.city}</button><button className="btn-main" onClick={() => void move(moveTo)}>Change to {moveTo.city}</button></div>
        </Dialog>
      )}
      {open && <Menu id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

const Notice = ({ children }: { children: React.ReactNode }) => <p role="status" className="mt-4 rounded-2xl bg-marigold-soft px-4 py-3 font-medium">{children}</p>;

function RestaurantCard({ r, onOpen }: { r: Found; onOpen: () => void }) {
  const fastest = Math.min(...r.dishes.map((d) => d.eta_minutes));
  return (
    <article className="flex h-full flex-col rounded-2xl border border-line bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><h3 className="font-display text-lg font-bold leading-tight">{r.name}</h3><p className="mt-0.5 text-sm text-muted">{r.cuisine}, {r.distance_km} km, from {fastest} min</p></div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-leaf-soft px-2 py-1 text-sm font-semibold"><Icon name="star" className="size-4 fill-marigold text-marigold" />{r.rating}</span>
      </div>
      <ul className="mt-4 grid flex-1 grid-cols-3 gap-3">
        {r.dishes.slice(0, 3).map((d) => (
          <li key={d.dish_id} className="flex min-w-0 flex-col text-center">
            <span className="relative mx-auto"><DishArt name={d.name} className="size-20 sm:size-24" /><span className="absolute -right-1 top-0"><VegMark type={d.veg_type} /></span></span>
            <p className="mt-2 line-clamp-3 text-sm font-medium leading-snug" title={d.name}>{d.name}</p>
            <p className="mb-2 mt-1 text-sm text-muted"><span className="font-semibold text-ink">{rupees(d.price)}</span> · {d.eta_minutes} min</p>
            <div className="mt-auto"><AddButton d={d} full /></div>
          </li>
        ))}
      </ul>
      <button className="mt-3 min-h-10 text-left text-sm font-semibold text-leaf hover:underline" onClick={onOpen}>See the full menu</button>
    </article>
  );
}

function Menu({ id, onClose }: { id: string; onClose: () => void }) {
  const { toast } = useShop();
  const [menu, setMenu] = useState<MenuData | null>(null);
  useEffect(() => { api<MenuData>(`/api/restaurants/${id}/menu`).then(setMenu, (e) => { toast(messageOf(e), true); onClose(); }); }, [id, onClose, toast]);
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
                <AddButton d={d} disabled={!menu.restaurant.is_open} />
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
