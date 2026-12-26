"use client";
import { api, messageOf, rupees, type CartData } from "./api";
import { DishArt } from "./DishArt";
import { useShop } from "./shop";
import { Icon, Spice, VegMark } from "./ui";

export interface CardDish { dish_id: string; name: string; price: number; spice_level: number; eta_minutes: number; rating: number; veg_type: string }

/** "Add", which turns into − 1 + once the dish is in the cart. */
export function AddButton({ d, disabled, full }: { d: { dish_id: string; name: string }; disabled?: boolean; full?: boolean }) {
  const { cart, setCart, add, toast } = useShop();
  const count = cart?.items.find((i) => i.dish_id === d.dish_id && !i.added_by)?.quantity ?? 0;
  const set = (quantity: number) => api<CartData>("/api/cart/items", "PATCH", { dish_id: d.dish_id, quantity }).then(setCart, (e) => toast(messageOf(e), true));
  if (!count) return <button className={`btn-quiet px-4 text-leaf ${full ? "w-full" : ""}`} disabled={disabled} onClick={() => void add([d])}>Add<span className="sr-only"> {d.name}</span></button>;
  return (
    <div className={`inline-flex items-center justify-between rounded-xl bg-leaf text-leaf-ink ${full ? "w-full" : ""}`}>
      <button aria-label={`One less ${d.name}`} className="h-11 min-w-9 flex-1 text-lg" onClick={() => set(count - 1)}>−</button>
      <span key={count} className="pop-in w-5 text-center font-semibold tabular-nums">{count}</span>
      <button aria-label={`One more ${d.name}`} className="h-11 min-w-9 flex-1 text-lg" onClick={() => set(count + 1)}>+</button>
    </div>
  );
}

export function DishCard({ d, from, onAdd, disabled, stepper }: { d: CardDish; from?: string; onAdd?: () => void; disabled?: boolean; stepper?: boolean }) {
  return (
    <article className="flex w-52 flex-col rounded-2xl border border-line bg-card p-3">
      <div className="flex items-start justify-between gap-2"><DishArt name={d.name} className="size-20" /><VegMark type={d.veg_type} /></div>
      <h3 className="mt-2 text-sm font-semibold leading-snug">{d.name}</h3>
      {from && <p className="text-sm text-muted">{from}</p>}
      <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted"><span className="inline-flex items-center gap-1"><Icon name="clock" className="size-4" />{d.eta_minutes} min</span><Spice level={d.spice_level} /></p>
      <div className="mt-auto flex items-center justify-between pt-3">
        <span className="font-semibold tabular-nums">{rupees(d.price)}</span>
        {stepper && <AddButton d={d} />}
        {onAdd && <button className="btn-quiet px-4" disabled={disabled} onClick={onAdd}>Add<span className="sr-only"> {d.name}</span></button>}
      </div>
    </article>
  );
}

export interface TicketData { confirmation_id: string; cart: CartData; delivery_address: string; requires_second_confirmation: boolean; second_confirmation_reasons: string[] }
export type TicketState = "live" | "waiting" | "placed" | "replaced";

/** The preview, as the slip a kitchen would get. It carries the real confirmation id, and is stamped only when the order exists. */
export function Ticket({ t, state, onYes, onNo }: { t: TicketData; state: TicketState; onYes: () => void; onNo: () => void }) {
  if (state === "replaced") return <p className="text-sm text-muted">Earlier preview, {rupees(t.cart.total)}. Replaced by a newer one.</p>;
  const checks = [`${t.cart.avoiding.diet} diet`, ...t.cart.avoiding.allergens.map((a) => `no ${a.replace("_", " ")}`)];
  return (
    <div className="max-w-sm">
      <div className="drop-shadow-md">
        <section aria-label="Order preview" className="ticket print-in relative text-sm">
          <div className="flex items-baseline justify-between gap-2"><h3 className="text-base font-bold">{t.cart.restaurant?.name}</h3><span>{t.cart.eta_minutes} min</span></div>
          <p className="text-xs">To: {t.delivery_address}</p>
          <div className="ticket-rule my-3" />
          <ul className="space-y-1.5">
            {t.cart.items.map((i) => (
              <li key={`${i.dish_id}${i.added_by}`} className="flex gap-2"><span className="w-7 shrink-0">{i.quantity} x</span><span className="flex-1">{i.name}{i.added_by && <span className="block text-xs">for {i.added_by}</span>}</span><span>{rupees(i.line_total)}</span></li>
            ))}
          </ul>
          <div className="ticket-rule my-3" />
          <div className="flex justify-between text-base font-bold"><span>Total</span><span>{rupees(t.cart.total)}</span></div>
          <p className="mt-2 text-xs">Checked: {checks.join(", ")}</p>
          <p className="text-xs">No. {t.confirmation_id.slice(5, 15)}, valid 10 min, one use</p>
          {state === "placed" && <p className="stamp stamp-in absolute bottom-[3.9rem] left-[34%] bg-[#fffcf0]/85 px-3 py-1 text-lg font-bold">Ordered</p>}
        </section>
      </div>
      {t.requires_second_confirmation && state !== "placed" && <p className="mt-2 rounded-xl bg-marigold-soft px-3 py-2 text-sm">Genie will check with you twice, because {t.second_confirmation_reasons.join(" and ")}.</p>}
      {state === "live" && <div className="mt-3 flex gap-2"><button className="btn-main flex-1" onClick={onYes}>Yes, place the order</button><button className="btn-quiet" onClick={onNo}>Not yet</button></div>}
    </div>
  );
}
