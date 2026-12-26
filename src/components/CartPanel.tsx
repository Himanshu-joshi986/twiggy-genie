"use client";
import { useState } from "react";
import { allergenLabel, api, messageOf, rupees, type CartData } from "./api";
import { DishArt } from "./DishArt";
import { useShop } from "./shop";
import { Tracker } from "./Tracker";
import { Icon, VegMark } from "./ui";

function GroupLink() {
  const { toast } = useShop();
  const [url, setUrl] = useState("");
  async function share() {
    try {
      const { code } = await api<{ code: string }>("/api/group", "POST");
      const link = `${location.origin}/g/${code}`;
      setUrl(link);
      await navigator.clipboard.writeText(link).then(() => toast("Link copied. It works for 3 hours."), () => {});
    } catch (e) { toast(messageOf(e), true); }
  }
  return (
    <>
      <button className="btn-quiet mt-2 w-full" onClick={share}>Let friends add dishes</button>
      {url && <label className="mt-2 block text-sm text-muted">Send this to your friends<input readOnly value={url} onFocus={(e) => e.target.select()} className="field mt-1" /></label>}
    </>
  );
}

function Budget({ total, limit, label }: { total: number; limit: number; label: string }) {
  const over = total > limit;
  return (
    <div className="mt-3">
      <div className="h-2 overflow-hidden rounded-full bg-line"><div className={`h-full rounded-full transition-[width] duration-300 ${over ? "bg-chilli" : "bg-leaf"}`} style={{ width: `${Math.min(100, (total / limit) * 100)}%` }} /></div>
      <p className={`mt-1 text-sm ${over ? "font-medium text-chilli" : "text-muted"}`}>{over ? `${rupees(total - limit)} over your ${label} of ${rupees(limit)}` : `${rupees(limit - total)} left of your ${label} of ${rupees(limit)}`}</p>
    </div>
  );
}

export function CartPanel() {
  const { user, cart, order, busy, setCart, setView, say, toast } = useShop();
  const change = (dish_id: string, quantity: number, added_by?: string) => { api<CartData>("/api/cart/items", "PATCH", { dish_id, quantity, added_by }).then(setCart, (e) => toast(messageOf(e), true)); };
  const limits = cart?.avoiding ?? { diet: user.diet, allergens: user.allergens as string[] };
  const warnings = cart?.warnings.filter((w) => !/budget|limit/.test(w)) ?? [];
  return (
    <div className="space-y-4">
      {order && <Tracker key={order.order_id} order={order} />}
      <section aria-label="Cart" className="rounded-2xl border border-line bg-card p-4">
        <h2 className="font-display text-lg font-bold">Your cart</h2>
        {!cart?.items.length ? (
          <div className="py-5 text-center">
            <DishArt name="Veg Thali" className="mx-auto size-24 opacity-60 grayscale-[0.4]" />
            <p className="mt-3 text-sm text-muted">Nothing here yet. Ask Genie, or pick something yourself.</p>
            <button className="btn-quiet mt-3" onClick={() => setView("browse")}>Browse restaurants</button>
          </div>
        ) : (
          <>
            <p className="text-sm text-muted">{cart.restaurant?.name}, about {cart.eta_minutes} min</p>
            <ul className="mt-2 divide-y divide-line">
              {cart.items.map((i) => (
                <li key={`${i.dish_id}${i.added_by}`} className="flex items-start gap-3 py-3 text-sm">
                  <DishArt name={i.name} className="size-12" />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-start gap-1.5 font-medium leading-snug"><span className="pt-0.5"><VegMark type={i.veg_type} /></span>{i.name}</p>
                    {i.added_by && <p className="text-muted">{i.quantity} for {i.added_by}</p>}
                    {i.added_by ? <button disabled={busy} className="min-h-9 font-medium text-chilli underline disabled:opacity-50" onClick={() => change(i.dish_id, 0, i.added_by!)}>Remove</button> : (
                      <div className="mt-1.5 inline-flex items-center rounded-xl border border-line">
                        <button aria-label={`One less ${i.name}`} disabled={busy} onClick={() => change(i.dish_id, i.quantity - 1)} className="size-10 rounded-l-xl hover:bg-leaf-soft disabled:opacity-50">−</button>
                        <span className="w-7 text-center font-semibold tabular-nums">{i.quantity}</span>
                        <button aria-label={`One more ${i.name}`} disabled={busy || i.quantity >= 50} onClick={() => change(i.dish_id, i.quantity + 1)} className="size-10 rounded-r-xl hover:bg-leaf-soft disabled:opacity-50">+</button>
                      </div>
                    )}
                  </div>
                  <span className="font-medium tabular-nums">{rupees(i.line_total)}</span>
                </li>
              ))}
            </ul>
            <div className="flex items-baseline justify-between border-t border-line pt-3"><span className="font-semibold">Total</span><span className="font-display text-xl font-extrabold tabular-nums">{rupees(cart.total)}</span></div>
            <p className="text-sm text-muted">No delivery fee or tax is added.</p>
            {cart.max_total !== null ? <Budget total={cart.total} limit={cart.max_total} label="limit" /> : user.budget !== null && <Budget total={cart.total} limit={user.budget} label="budget" />}
            {warnings.map((w) => <p key={w} className="mt-2 rounded-xl bg-marigold-soft px-3 py-2 text-sm">{w}</p>)}
            <button className="btn-main mt-4 w-full" disabled={busy} onClick={() => say("Show me the order preview")}>Review order</button>
            <GroupLink />
          </>
        )}
      </section>
      <p className="flex gap-2 rounded-2xl bg-leaf-soft p-3 text-sm"><Icon name="shield" className="size-5 text-leaf" /><span>Every dish is checked against your {limits.diet} diet{limits.allergens.length > 0 && ` and for ${limits.allergens.map(allergenLabel).join(", ")}`}.</span></p>
    </div>
  );
}
