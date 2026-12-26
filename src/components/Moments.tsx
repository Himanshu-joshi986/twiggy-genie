"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { askToNotify, chime, notifyOutside, usePermission } from "./alerts";
import { api, messageOf, rupees, type OrderData } from "./api";
import { DishArt } from "./DishArt";
import { useShop } from "./shop";
import { Icon, type IconName } from "./ui";

export const STATUS: Record<string, { icon: IconName; title: string; body: (o: OrderData) => string }> = {
  PLACED: { icon: "orders", title: "Order placed", body: (o) => `${o.restaurant_name} has your order` },
  ACCEPTED: { icon: "check", title: "The kitchen said yes", body: (o) => `${o.restaurant_name} accepted your order` },
  PREPARING: { icon: "pot", title: "Your food is cooking", body: (o) => `${o.restaurant_name} started on ${o.items[0].name}` },
  OUT_FOR_DELIVERY: { icon: "scooter", title: "On the way to you", body: (o) => `The rider left ${o.restaurant_name}` },
  DELIVERED: { icon: "home", title: "Your food is here", body: (o) => `${o.restaurant_name} delivered your order. Enjoy!` },
  CANCELLED: { icon: "close", title: "Order cancelled", body: () => "Nothing will be cooked or charged" },
};

/** Remembered per order, so that a reload never celebrates the same thing twice. */
function firstTime(o: OrderData) {
  const key = `twiggy-seen-${o.order_id}-${o.status}`;
  try { if (localStorage.getItem(key)) return false; localStorage.setItem(key, "1"); } catch { /* private mode */ }
  return true;
}

/** Watches the current order. Every change gets a pop-up, a sound and, in the background, a system notification. */
export function Moments() {
  const { order, announce } = useShop();
  const [big, setBig] = useState<OrderData | null>(null);
  const latest = useRef(order);
  useEffect(() => { latest.current = order; });
  const status = order?.status, id = order?.order_id;
  useEffect(() => {
    const o = latest.current;
    if (!o || !firstTime(o)) return;
    const age = Date.now() - new Date(o.placed_at).getTime();
    if (age > 10 * 60_000 || (o.status === "PLACED" && age > 60_000)) return; // old news
    const s = STATUS[o.status];
    void notifyOutside(s.title, s.body(o), o.order_id);
    if (o.status === "PLACED" || o.status === "DELIVERED") {
      setBig(o);
      chime(o.status === "PLACED" ? "placed" : "delivered");
    } else {
      announce({ icon: s.icon, title: s.title, body: s.body(o) });
      chime("step");
    }
  }, [status, id, announce]);
  // The tab itself says where the food is, for people who are looking at another one.
  useEffect(() => {
    if (!status || status === "DELIVERED" || status === "CANCELLED") return;
    const before = document.title;
    document.title = `${STATUS[status].title} | Twiggy Genie`;
    return () => { document.title = before; };
  }, [status]);
  if (!big) return null;
  return <Celebration key={big.order_id + big.status} order={big} onClose={() => setBig(null)} />;
}

function Celebration({ order, onClose }: { order: OrderData; onClose: () => void }) {
  const { setView } = useShop();
  const ref = useRef<HTMLDialogElement>(null);
  const done = order.status === "DELIVERED";
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal(); ref.current?.querySelector<HTMLElement>("[data-main]")?.focus(); }, []);
  const close = () => ref.current?.close();
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => { if (!(e.target as Element).closest("[data-card]")) close(); }} aria-label={done ? "Your food is here" : "Order placed"} className="moment m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-transparent p-0 text-ink backdrop:bg-hero/[0.97]">
      <Confetti strong={done} />
      <div className="relative grid h-full place-items-center overflow-y-auto p-4">
        <div data-card className="w-full max-w-md text-center text-white">
          {done ? <Delivered order={order} onClose={close} /> : <Placed order={order} onTrack={() => { close(); setView("cart"); }} onClose={close} />}
        </div>
      </div>
    </dialog>
  );
}

const headline = "pop-in font-display text-4xl font-extrabold leading-tight sm:text-5xl";
const onDark = "btn border border-white/30 text-white hover:bg-white/10";

function Placed({ order, onTrack, onClose }: { order: OrderData; onTrack: () => void; onClose: () => void }) {
  return (
    <>
      <h2 className={headline}>Order placed!</h2>
      <p className="mt-2 text-lg text-white/85">{order.restaurant_name} has it. About {order.eta_minutes} min to your door.</p>
      <div className="mx-auto mt-6 max-w-xs drop-shadow-2xl">
        <div className="ticket print-in relative text-left text-sm">
          <p className="text-base font-bold">{order.restaurant_name}</p>
          <div className="ticket-rule my-3" />
          <ul className="space-y-1.5">{order.items.slice(0, 4).map((i, n) => <li key={n} className="flex gap-2"><span className="w-7 shrink-0">{i.quantity} x</span><span className="flex-1">{i.name}</span><span>{rupees(i.quantity * i.unit_price)}</span></li>)}</ul>
          {order.items.length > 4 && <p className="mt-1 text-xs">and {order.items.length - 4} more</p>}
          <div className="ticket-rule my-3" />
          <p className="flex justify-between text-base font-bold"><span>Total</span><span>{rupees(order.total)}</span></p>
          <p className="mt-3 min-h-10 pr-32 text-xs">To: {order.delivery_address}</p>
          <p className="stamp stamp-in absolute bottom-4 right-4 bg-[#fffcf0]/85 px-3 py-1 text-xl font-bold" style={{ animationDelay: "0.55s" }}>Ordered</p>
        </div>
      </div>
      <div className="mt-7 flex flex-wrap justify-center gap-2">
        <button className="btn bg-marigold text-[#2b1d02] hover:opacity-90" onClick={onTrack} data-main>Track my order</button>
        <NotifyButton className={onDark} />
        <button className={onDark} onClick={onClose}>Close</button>
      </div>
    </>
  );
}

function Delivered({ order, onClose }: { order: OrderData; onClose: () => void }) {
  const { add, say } = useShop();
  const [hero, ...rest] = order.items;
  return (
    <>
      <div className="relative mx-auto size-56 sm:size-64">
        <DishArt name={hero.name} className="plate-in absolute inset-x-0 bottom-0 mx-auto size-48 drop-shadow-2xl sm:size-56" />
        <Cloche className="cloche absolute inset-x-0 bottom-8 mx-auto w-56 sm:w-64" />
      </div>
      <h2 className={`mt-4 ${headline}`} style={{ animationDelay: "0.75s" }}>Your food is here!</h2>
      <p className="mt-2 text-lg text-white/85">{hero.name}{rest.length > 0 && ` and ${rest.length} more`}, from {order.restaurant_name}. Enjoy your meal.</p>
      <div className="mt-6 rounded-2xl bg-white/10 p-4"><Stars order={order} /></div>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <button className="btn bg-marigold text-[#2b1d02] hover:opacity-90" onClick={onClose} data-main>Time to eat</button>
        <button className={onDark} onClick={() => { onClose(); void add(order.items, () => say("Show me the order preview")); }}>Order it again</button>
      </div>
    </>
  );
}

/** The steel dome that lifts off the plate. */
const Cloche = ({ className }: { className: string }) => (
  <svg viewBox="0 0 240 150" aria-hidden className={className}>
    <defs><linearGradient id="steel" x1="0" x2="1"><stop offset="0" stopColor="#8d9a93" /><stop offset=".28" stopColor="#f4f8f5" /><stop offset=".55" stopColor="#b9c5be" /><stop offset="1" stopColor="#75827b" /></linearGradient></defs>
    <circle cx="120" cy="16" r="11" fill="url(#steel)" /><path d="M18 132C18 68 64 26 120 26s102 42 102 106Z" fill="url(#steel)" /><rect x="6" y="130" width="228" height="13" rx="6.5" fill="url(#steel)" />
    <path d="M52 112c4-32 22-52 44-60" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" opacity=".75" />
  </svg>
);

const WORDS = ["", "Sorry about that", "Could be better", "It was okay", "Really good", "Loved it!"];
export function Stars({ order }: { order: OrderData }) {
  const { order: current, setOrder, toast } = useShop();
  const [picked, setPicked] = useState<number | null>(null);
  const mine = picked ?? order.rating ?? 0;
  const [over, setOver] = useState(0);
  const shown = over || mine;
  async function rate(stars: number) {
    setOver(0);
    setPicked(stars);
    try {
      const o = await api<OrderData>(`/api/orders/${order.order_id}/rate`, "POST", { stars });
      if (current?.order_id === o.order_id) setOrder(o);
    } catch (e) { setPicked(null); toast(messageOf(e), true); }
  }
  return (
    <div className="text-center">
      <p className="font-semibold" aria-live="polite">{shown ? WORDS[shown] : "How was it?"}</p>
      <div className="mt-1 flex justify-center" onMouseLeave={() => setOver(0)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" aria-label={`${n} ${n === 1 ? "star" : "stars"}`} aria-pressed={mine === n} onMouseMove={() => { if (over !== n) setOver(n); }} onClick={() => void rate(n)} className="size-11 transition-transform hover:scale-110 active:scale-95">
            <Icon name="star" className={`mx-auto size-8 text-marigold ${n <= shown ? "fill-marigold" : ""}`} />
          </button>
        ))}
      </div>
    </div>
  );
}

export function NotifyButton({ className = "btn-quiet" }: { className?: string }) {
  const permission = usePermission();
  if (permission === "granted") return <p className="inline-flex min-h-11 items-center gap-2 px-2 text-sm"><Icon name="bell" />Notifications are on</p>;
  if (permission !== "default") return null;
  return <button type="button" className={className} onClick={() => void askToNotify()}><Icon name="bell" />Notify me</button>;
}

/** Paper scraps and leaves in the brand colours. Skipped for people who ask for less motion. */
function Confetti({ strong }: { strong: boolean }) {
  const start = useCallback((canvas: HTMLCanvasElement | null) => {
    const g = canvas?.getContext("2d");
    if (!canvas || !g || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const scale = Math.min(devicePixelRatio, 2), w = innerWidth, h = innerHeight;
    canvas.width = w * scale; canvas.height = h * scale; g.scale(scale, scale);
    const colours = ["#eda21a", "#62cb8d", "#ff917a", "#fffcf0", "#f7bb48"];
    const bits = Array.from({ length: strong ? 170 : 90 }, (_, i) => {
      const left = i % 2 === 0, power = 0.55 + Math.random() * 0.75;
      return { x: left ? -10 : w + 10, y: h * 0.72, vx: (left ? 1 : -1) * power * Math.min(w, 1100) * 0.75, vy: -power * h * 1.15, size: 6 + Math.random() * 8, turn: Math.random() * 6, spin: (Math.random() - 0.5) * 12, colour: colours[i % colours.length], leaf: i % 3 === 0, wait: strong ? 0.6 + Math.random() * 0.5 : 0.3 + Math.random() * 0.3 };
    });
    let frame = 0, last = performance.now(), time = 0;
    const draw = (now: number) => {
      const dt = Math.min(0.04, (now - last) / 1000);
      last = now; time += dt;
      g.clearRect(0, 0, w, h);
      let alive = false;
      for (const b of bits) {
        if (time < b.wait) { alive = true; continue; }
        b.vy += h * 1.25 * dt; b.vx *= 1 - 0.9 * dt; b.vy *= 1 - 0.5 * dt;
        b.x += b.vx * dt; b.y += b.vy * dt; b.turn += b.spin * dt;
        if (b.y > h + 30) continue;
        alive = true;
        g.save(); g.translate(b.x, b.y); g.rotate(b.turn); g.scale(1, Math.cos(b.turn * 1.7)); g.fillStyle = b.colour;
        g.beginPath();
        if (b.leaf) { g.moveTo(-b.size, 0); g.quadraticCurveTo(0, -b.size * 0.8, b.size, 0); g.quadraticCurveTo(0, b.size * 0.8, -b.size, 0); } else g.rect(-b.size / 2, -b.size / 3, b.size, b.size * 0.66);
        g.fill(); g.restore();
      }
      if (alive) frame = requestAnimationFrame(draw); else g.clearRect(0, 0, w, h);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [strong]);
  return <canvas ref={start} aria-hidden className="pointer-events-none absolute inset-0 z-10 size-full" />;
}
