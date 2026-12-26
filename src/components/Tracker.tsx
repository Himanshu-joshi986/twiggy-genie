"use client";
import { useEffect, useRef, useState } from "react";
import { api, messageOf, rupees, type OrderData } from "./api";
import { useMuted } from "./alerts";
import { DishArt } from "./DishArt";
import { NotifyButton, STATUS, Stars } from "./Moments";
import { useShop } from "./shop";
import { Icon } from "./ui";

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const SHORT = ["Placed", "Accepted", "Cooking", "On the way", "Delivered"];
const clock = (at?: string) => (at ? new Date(at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }).replace(/ ?[ap]m$/i, "") : "");
const ROAD = "M34 74C70 74 66 30 108 30s42 48 84 48 40-40 74-40";
const DEMO_SECONDS = 180;
const RIDE = [120, 180];

export function Tracker({ order }: { order: OrderData }) {
  const { setOrder, toast } = useShop();
  const [muted, flipSound] = useMuted();
  const road = useRef<SVGPathElement>(null);
  const [now, setNow] = useState(() => Date.now());
  const [cancelling, setCancelling] = useState(false);
  const live = order.status !== "DELIVERED" && order.status !== "CANCELLED";
  useEffect(() => { if (!live) return; const t = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t); }, [live]);

  const elapsed = Math.max(0, (now - new Date(order.placed_at).getTime()) / 1000);
  // The server decides the status; the clock only moves the rider within "on the way".
  const ride = order.status === "DELIVERED" ? 1 : order.status === "OUT_FOR_DELIVERY" ? Math.min(0.97, Math.max(0, (elapsed - RIDE[0]) / (RIDE[1] - RIDE[0]))) : 0;
  const [at, setAt] = useState({ x: 34, y: 74, length: 0 });
  useEffect(() => { const p = road.current; if (!p) return; const length = p.getTotalLength(); const { x, y } = p.getPointAtLength(length * ride); setAt({ x, y, length }); }, [ride]);
  const minutes = Math.max(1, Math.ceil(order.eta_minutes * (1 - Math.min(elapsed, DEMO_SECONDS) / DEMO_SECONDS)));
  const step = STEPS.indexOf(order.status);

  async function cancel() {
    setCancelling(true);
    try { setOrder(await api<OrderData>(`/api/orders/${order.order_id}/cancel`, "POST")); } catch (e) { toast(messageOf(e), true); }
    setCancelling(false);
  }
  return (
    <section aria-label="Current order" className="overflow-hidden rounded-2xl border border-line bg-card">
      <div className="p-4 pb-0">
        <div className="flex items-start justify-between gap-3">
          <div><h2 className="font-display text-lg font-bold" aria-live="polite">{STATUS[order.status].title}</h2><p className="text-sm text-muted">{order.restaurant_name}</p></div>
          {!live && <button className="-mr-1 -mt-1 grid size-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-leaf-soft" aria-label="Hide this order" onClick={() => setOrder(null)}><Icon name="close" className="size-4" /></button>}
          {live && <p className="shrink-0 text-right font-display text-2xl font-extrabold leading-none tabular-nums">{minutes}<span className="block font-sans text-sm font-normal text-muted">min left</span></p>}
        </div>
      </div>
      {order.status === "DELIVERED" && <DishArt name={order.items[0].name} className="mx-auto my-2 size-32" />}
      {live && (
        <svg viewBox="0 0 300 104" role="img" aria-label={`Route from ${order.restaurant_name} to you, ${STATUS[order.status].title}`} className="mt-1 w-full">
          <path ref={road} d={ROAD} fill="none" stroke="var(--line)" strokeWidth="10" strokeLinecap="round" />
          <path d={ROAD} fill="none" stroke="var(--leaf)" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${at.length * ride} 999`} opacity={ride ? 1 : 0} />
          <path d={ROAD} fill="none" stroke="var(--card)" strokeWidth="1.5" strokeDasharray="5 6" />
          <g transform="translate(18 58)"><circle cx="16" cy="16" r="19" fill="var(--marigold)" /><path d="M7 14h18v5a6 6 0 0 1-6 6h-6a6 6 0 0 1-6-6v-5ZM5 14h22" fill="#3a2706" stroke="#3a2706" strokeWidth="2" strokeLinecap="round" />
            {order.status === "PREPARING" && <g stroke="var(--muted)" strokeWidth="2" strokeLinecap="round" fill="none"><path className="steam" d="M12 -7c-3-4 3-5 0-9" /><path className="steam" d="M20 -7c-3-4 3-5 0-9" /></g>}</g>
          <g transform="translate(250 22)"><circle cx="16" cy="16" r="19" fill="var(--leaf)" /><path d="M7 16 16 8l9 8M10 15v9h12v-9" fill="none" stroke="var(--leaf-ink)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></g>
          {order.status === "OUT_FOR_DELIVERY" && <g transform={`translate(${at.x - 14} ${at.y - 24})`}><circle cx="6" cy="22" r="5" fill="var(--ink)" /><circle cx="24" cy="22" r="5" fill="var(--ink)" /><path d="M6 20h10l4-9h5M20 11l4 9" stroke="var(--chilli)" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" /><rect x="-1" y="4" width="12" height="11" rx="2" fill="var(--chilli)" /><circle cx="17" cy="1" r="4" fill="var(--ink)" /></g>}
        </svg>
      )}
      <div className="p-4 pt-2">
        {live && (
          <ol className="relative mb-4 grid grid-cols-5 text-center">
            <li aria-hidden className="absolute inset-x-[10%] top-[1.05rem] h-1 rounded-full bg-line"><span className="block h-full rounded-full bg-leaf transition-[width] duration-700" style={{ width: `${(step / 4) * 100}%` }} /></li>
            {STEPS.map((s, i) => (
              <li key={s} aria-current={i === step ? "step" : undefined} className="relative">
                <span className={`mx-auto grid size-9 place-items-center rounded-full border-2 transition-colors duration-500 ${i < step ? "border-leaf bg-leaf text-leaf-ink" : i === step ? "ring-pulse border-marigold bg-marigold text-[#2b1d02]" : "border-line bg-card text-muted"}`}><Icon name={i < step ? "check" : STATUS[s].icon} className="size-5" /></span>
                <span className={`mt-1 block text-xs leading-tight ${i === step ? "font-semibold" : "text-muted"}`}>{SHORT[i]}<span className="block tabular-nums">{clock(order.timeline.find((t) => t.status === s)?.at)}</span></span>
              </li>
            ))}
          </ol>
        )}
        {order.status === "DELIVERED" && <div className="mb-3 rounded-xl bg-leaf-soft p-3"><Stars order={order} /></div>}
        <p className="text-sm">{order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}, {rupees(order.total)}</p>
        {live && <p className="mt-1 text-sm text-muted">Demo speed: the whole trip takes 3 minutes.</p>}
        {live && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <NotifyButton />
            <button type="button" className="btn-quiet" aria-pressed={!muted} onClick={flipSound}><Icon name={muted ? "mute" : "sound"} />{muted ? "Sound off" : "Sound on"}</button>
          </div>
        )}
        {order.can_cancel && <button className="btn-quiet mt-3 w-full" disabled={cancelling} onClick={cancel}>Cancel order</button>}
      </div>
    </section>
  );
}
