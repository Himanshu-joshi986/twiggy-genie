"use client";
import { useEffect, useState } from "react";
import { api, messageOf, rupees, type HistoryData } from "./api";
import { DishArt } from "./DishArt";
import { useShop } from "./shop";
import { Stars } from "./Moments";
import { ErrorNote } from "./ui";

const NAMES: Record<string, string> = { PLACED: "Placed", ACCEPTED: "Accepted", PREPARING: "Cooking", OUT_FOR_DELIVERY: "On the way", DELIVERED: "Delivered", CANCELLED: "Cancelled" };

export function Orders() {
  const { order, add, say, setView } = useShop();
  const [data, setData] = useState<HistoryData | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api<HistoryData>("/api/orders").then(setData, (e) => setError(messageOf(e))); }, [order?.status, order?.order_id]);
  const preview = () => say("Show me the order preview");
  return (
    <div className="relative h-full overflow-y-auto px-4 py-6">
      <div className="mx-auto max-w-3xl">
        <h1 className="font-display text-3xl font-extrabold">Your orders</h1>
        {error && <div className="mt-4"><ErrorNote>{error}</ErrorNote></div>}
        {data && !data.recent_orders.length && (
          <div className="py-12 text-center"><DishArt name="Masala Dosa" className="mx-auto size-28" /><p className="mt-4 text-muted">You have not ordered yet. Your usuals will show up here once you do.</p><button className="btn-main mt-4" onClick={() => setView("chat")}>Ask Genie for something</button></div>
        )}
        {!!data?.usuals.length && (
          <section className="mt-6">
            <h2 className="font-display text-lg font-bold">Your usuals</h2>
            <ul className="scroll-row mt-2 pb-2">
              {data.usuals.map((u) => (
                <li key={u.dish_id} className="flex w-64 items-center gap-3 rounded-2xl border border-line bg-card p-3">
                  <DishArt name={u.name} className="size-14" />
                  <div className="min-w-0 flex-1 text-sm"><p className="font-semibold leading-snug">{u.name}</p><p className="text-muted">{rupees(u.price)}, {u.times_ordered === 1 ? "once" : `${u.times_ordered} times`}</p></div>
                  <button className="btn-quiet px-3" disabled={!u.is_open} onClick={() => add([u], preview)}>{u.is_open ? "Order" : "Closed"}</button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <ul className="mt-6 space-y-4">
          {data?.recent_orders.map((o) => (
            <li key={o.order_id} className="rounded-2xl border border-line bg-card p-4">
              <div className="flex items-start justify-between gap-3">
                <div><h2 className="font-display text-lg font-bold">{o.restaurant_name}</h2><p className="text-sm text-muted">{new Date(o.placed_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</p></div>
                <span className={`rounded-full px-3 py-1 text-sm font-semibold ${o.status === "CANCELLED" ? "bg-chilli-soft text-chilli" : o.status === "DELIVERED" ? "bg-leaf-soft text-leaf" : "bg-marigold-soft"}`}>{NAMES[o.status]}</span>
              </div>
              <ul className="mt-3 space-y-1 text-sm">{o.items.map((i, n) => <li key={n} className="flex items-center gap-2"><DishArt name={i.name} className="size-9" /><span className="flex-1">{i.quantity} × {i.name}</span><span className="tabular-nums">{rupees(i.quantity * i.unit_price)}</span></li>)}</ul>
              {o.status === "DELIVERED" && <div className="mt-3 rounded-xl bg-leaf-soft p-2"><Stars order={o} /></div>}
              <div className="mt-3 flex items-center justify-between border-t border-line pt-3"><span className="font-semibold tabular-nums">{rupees(o.total)}</span><button className="btn-quiet" onClick={() => add(o.items, preview)}>Order again</button></div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
