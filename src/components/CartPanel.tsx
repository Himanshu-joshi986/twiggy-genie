"use client";
import { useState } from "react";
import { api, messageOf, rupees, type CartData, type OrderData, type User } from "./api";
import { ErrorNote, VegMark } from "./ui";

const STEPS = [["PLACED", "Placed"], ["ACCEPTED", "Accepted"], ["PREPARING", "Preparing"], ["OUT_FOR_DELIVERY", "On the way"], ["DELIVERED", "Delivered"]] as const;

function Tracker({ order, onChange }: { order: OrderData; onChange: (o: OrderData) => void }) {
  const [error, setError] = useState("");
  const at = STEPS.findIndex(([s]) => s === order.status);
  const cancelled = order.status === "CANCELLED";
  return (
    <section aria-label="Current order" className="rounded-2xl border border-line bg-card p-4">
      <div className="flex items-baseline justify-between gap-2"><h2 className="font-display text-lg font-bold">Your order</h2><span className="text-sm text-muted">{rupees(order.total)}</span></div>
      <p className="text-sm text-muted">{order.restaurant_name}: {order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</p>
      {cancelled ? <p className="mt-3 font-semibold text-chilli">Cancelled</p> : (
        <ol className="mt-4 grid grid-cols-5 gap-1">
          {STEPS.map(([s, text], i) => (
            <li key={s} aria-current={i === at ? "step" : undefined} className="text-xs">
              <span className={`mb-1.5 block h-1.5 rounded-full ${i <= at ? "bg-leaf" : "bg-line"} ${i === at && s !== "DELIVERED" ? "pulse-dot" : ""}`} />
              <span className={i === at ? "font-semibold" : "text-muted"}>{text}</span>
            </li>
          ))}
        </ol>
      )}
      {order.can_cancel && <button className="btn-quiet mt-4 w-full" onClick={() => api<OrderData>(`/api/orders/${order.order_id}/cancel`, "POST").then(onChange, (e) => setError(messageOf(e)))}>Cancel order</button>}
      {error && <div className="mt-2"><ErrorNote>{error}</ErrorNote></div>}
    </section>
  );
}

function GroupLink() {
  const [url, setUrl] = useState("");
  const [note, setNote] = useState("");
  async function share() {
    try {
      const { code } = await api<{ code: string }>("/api/group", "POST");
      const link = `${location.origin}/g/${code}`;
      setUrl(link);
      await navigator.clipboard.writeText(link).then(() => setNote("Link copied. It works for 3 hours."), () => setNote("Copy this link. It works for 3 hours."));
    } catch (e) { setNote(messageOf(e)); }
  }
  return (
    <div className="mt-2">
      <button className="btn-quiet w-full" onClick={share}>Let friends add dishes</button>
      {url && <input readOnly value={url} aria-label="Group order link" onFocus={(e) => e.target.select()} className="field mt-2" />}
      {note && <p role="status" className="mt-1 text-sm text-muted">{note}</p>}
    </div>
  );
}

export function CartPanel({ user, cart, order, busy, setCart, setOrder, onReview }: {
  user: User; cart: CartData | null; order: OrderData | null; busy: boolean; setCart: (c: CartData) => void; setOrder: (o: OrderData) => void; onReview: () => void;
}) {
  const [error, setError] = useState("");
  const change = (dish_id: string, quantity: number, added_by?: string) => { setError(""); api<CartData>("/api/cart/items", "PATCH", { dish_id, quantity, added_by }).then(setCart, (e) => setError(messageOf(e))); };
  return (
    <div className="space-y-4">
      {order && <Tracker order={order} onChange={setOrder} />}
      <section aria-label="Cart" className="rounded-2xl border border-line bg-card p-4">
        <h2 className="font-display text-lg font-bold">Cart</h2>
        {!cart?.items.length ? <p className="mt-1 text-sm text-muted">Empty. Dishes Genie picks for you appear here.</p> : (
          <>
            <p className="text-sm text-muted">{cart.restaurant?.name}, about {cart.eta_minutes} min</p>
            <ul className="mt-3 divide-y divide-line">
              {cart.items.map((i) => (
                <li key={`${i.dish_id}${i.added_by}`} className="flex items-start gap-2 py-3 text-sm">
                  <span className="pt-0.5"><VegMark type={i.veg_type} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{i.name}</p>
                    <p className="text-muted">{rupees(i.unit_price)}, spice {i.spice_level}/5{i.added_by && `, added by ${i.added_by}`}</p>
                    {i.added_by ? <button disabled={busy} className="mt-1 min-h-9 font-medium text-chilli underline disabled:opacity-50" onClick={() => change(i.dish_id, 0, i.added_by!)}>Remove {i.quantity > 1 ? `all ${i.quantity}` : ""}</button> : (
                      <div className="mt-1.5 inline-flex items-center rounded-lg border border-line">
                        <button aria-label={`One less ${i.name}`} disabled={busy} onClick={() => change(i.dish_id, i.quantity - 1)} className="size-9 disabled:opacity-50">−</button>
                        <span className="w-6 text-center tabular-nums">{i.quantity}</span>
                        <button aria-label={`One more ${i.name}`} disabled={busy || i.quantity >= 50} onClick={() => change(i.dish_id, i.quantity + 1)} className="size-9 disabled:opacity-50">+</button>
                      </div>
                    )}
                  </div>
                  <span className="font-medium tabular-nums">{rupees(i.line_total)}</span>
                </li>
              ))}
            </ul>
            <div className="flex justify-between border-t border-line pt-3 font-semibold"><span>Total</span><span className="tabular-nums">{rupees(cart.total)}</span></div>
            <p className="text-sm text-muted">No delivery fee or tax is added.</p>
            {cart.warnings.map((w) => <p key={w} className="mt-2 rounded-lg bg-marigold-soft px-3 py-2 text-sm">{w}</p>)}
            <button className="btn-main mt-3 w-full" disabled={busy} onClick={onReview}>Review order</button>
            <GroupLink />
          </>
        )}
        {error && <div className="mt-2"><ErrorNote>{error}</ErrorNote></div>}
      </section>
      <p className="px-1 text-sm text-muted">Checked on every dish: {cart?.avoiding.diet ?? user.diet} diet{(cart?.avoiding.allergens ?? user.allergens).length ? `, no ${(cart?.avoiding.allergens ?? user.allergens).map((a) => a.replace("_", " ")).join(", ")}` : ""}.</p>
    </div>
  );
}
