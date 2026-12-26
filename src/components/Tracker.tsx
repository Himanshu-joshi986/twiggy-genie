"use client";
import { useEffect, useRef, useState } from "react";
import { api, messageOf, rupees, type OrderData } from "./api";
import { useShop } from "./shop";

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const SAY: Record<string, string> = { PLACED: "Sent to the kitchen", ACCEPTED: "The kitchen said yes", PREPARING: "Cooking now", OUT_FOR_DELIVERY: "On the way to you", DELIVERED: "Delivered. Enjoy!", CANCELLED: "Cancelled" };
const ROAD = "M34 74C70 74 66 30 108 30s42 48 84 48 40-40 74-40";
const DEMO_SECONDS = 180;
const RIDE = [120, 180];

export function Tracker({ order }: { order: OrderData }) {
  const { setOrder, toast } = useShop();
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
          <div><h2 className="font-display text-lg font-bold" aria-live="polite">{SAY[order.status]}</h2><p className="text-sm text-muted">{order.restaurant_name}</p></div>
          {live && <p className="shrink-0 text-right font-display text-2xl font-extrabold leading-none tabular-nums">{minutes}<span className="block font-sans text-sm font-normal text-muted">min left</span></p>}
        </div>
      </div>
      {order.status !== "CANCELLED" && (
        <svg viewBox="0 0 300 104" role="img" aria-label={`Route from ${order.restaurant_name} to you, ${SAY[order.status]}`} className="mt-1 w-full">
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
        {order.status !== "CANCELLED" && <div aria-hidden className="mb-3 grid grid-cols-5 gap-1">{STEPS.map((s, i) => <span key={s} className={`h-1.5 rounded-full ${i <= step ? "bg-leaf" : "bg-line"} ${i === step && live ? "pulse-dot" : ""}`} />)}</div>}
        <p className="text-sm">{order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}, {rupees(order.total)}</p>
        {live && <p className="mt-1 text-sm text-muted">Demo speed: the whole trip takes 3 minutes.</p>}
        {order.can_cancel && <button className="btn-quiet mt-3 w-full" disabled={cancelling} onClick={cancel}>Cancel order</button>}
      </div>
    </section>
  );
}
