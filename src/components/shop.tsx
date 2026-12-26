"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, messageOf, type CartData, type HistoryData, type OrderData, type User } from "./api";
import { Dialog, Icon, type IconName } from "./ui";

export type View = "chat" | "browse" | "cart" | "orders";
export interface PickedDish { dish_id: string; name: string; quantity?: number }

export interface News { icon: IconName; title: string; body: string }

interface Shop {
  /** Cuisines picked in Browse. They live here so the home screen can open Browse on one. */
  cuisines: string[]; setCuisines: (c: string[]) => void;
  user: User; cart: CartData | null; order: OrderData | null; busy: boolean; view: View;
  setBusy: (b: boolean) => void; setView: (v: View) => void; setCart: (c: CartData) => void; setOrder: (o: OrderData | null) => void;
  refreshCart: () => void; toast: (text: string, bad?: boolean) => void;
  /** A pop-up for news about an order. */
  announce: (n: News) => void;
  /** Adds dishes from one restaurant. Asks first if that would replace another restaurant's cart. */
  add: (dishes: PickedDish[], after?: () => void) => Promise<void>;
  /** Sends a message to Genie and shows the chat. */
  say: (text: string) => void; onSay: (fn: (text: string) => void) => void;
}
const Ctx = createContext<Shop | null>(null);
export const useShop = () => useContext(Ctx)!;

export function ShopProvider({ user, children }: { user: User; children: React.ReactNode }) {
  const [cart, setCart] = useState<CartData | null>(null);
  const [order, setOrder] = useState<OrderData | null>(null);
  const [cuisines, setCuisines] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<View>("chat");
  const [note, setNote] = useState<{ text: string; bad?: boolean; id: number } | null>(null);
  const [news, setNews] = useState<(News & { id: number }) | null>(null);
  const [conflict, setConflict] = useState<{ dishes: PickedDish[]; after?: () => void } | null>(null);
  const sayFn = useRef<((t: string) => void) | null>(null);

  const refreshCart = useCallback(() => { api<CartData>("/api/cart").then(setCart, () => {}); }, []);
  const toast = useCallback((text: string, bad?: boolean) => setNote({ text, bad, id: Date.now() }), []);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(null), 4500); return () => clearTimeout(t); }, [note]);

  const announce = useCallback((n: News) => setNews({ ...n, id: Date.now() }), []);
  useEffect(() => { if (!news) return; const t = setTimeout(() => setNews(null), 7000); return () => clearTimeout(t); }, [news]);

  const active = useRef(false);
  useEffect(() => { active.current = !!order && order.status !== "DELIVERED" && order.status !== "CANCELLED"; }, [order]);
  const hadItems = useRef(false);
  useEffect(() => { hadItems.current = !!cart?.items.length; }, [cart]);
  useEffect(() => {
    refreshCart();
    const findOrder = () => api<HistoryData>("/api/orders").then(({ recent_orders: [o] }) => { if (o && o.status !== "DELIVERED" && o.status !== "CANCELLED") setOrder(o); }, () => {});
    void findOrder();
    // Friends on a group link, or Claude over MCP, can change this cart too. If it empties by itself, look for an order placed there.
    const t = setInterval(() => {
      if (document.hidden && !active.current) return;
      api<CartData>("/api/cart").then((c) => { if (hadItems.current && !c.items.length && !active.current) void findOrder(); setCart(c); }, () => {});
    }, 10_000);
    return () => clearInterval(t);
  }, [refreshCart, user]);

  const add = useCallback(async (dishes: PickedDish[], after?: () => void, replace = false) => {
    const missed: string[] = [];
    let added = 0;
    for (const d of dishes) {
      try {
        setCart(await api<CartData>("/api/cart/items", "POST", { dish_id: d.dish_id, quantity: d.quantity ?? 1, replace_cart: replace && !added }));
        added++;
      } catch (e) {
        if (e instanceof ApiError && e.code === "DIFFERENT_RESTAURANT") return setConflict({ dishes, after });
        missed.push(messageOf(e).replace(/ This rule cannot.*$/, ""));
      }
    }
    if (missed.length) toast(missed[0], true);
    else toast(dishes.length === 1 ? `${dishes[0].name} is in your cart` : "Everything is in your cart");
    if (added) after?.();
  }, [toast]);

  const value = useMemo<Shop>(() => ({
    cuisines, setCuisines, user, cart, order, busy, view, setBusy, setView, setCart, setOrder, refreshCart, toast, announce, add,
    say: (t) => { setView("chat"); sayFn.current?.(t); }, onSay: (fn) => { sayFn.current = fn; },
  }), [cuisines, user, cart, order, busy, view, refreshCart, toast, announce, add]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-16 z-20 flex flex-col items-center gap-2 px-4">
        {news && (
          <div key={news.id} className="drop-in pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-2xl border border-line bg-card p-3 shadow-2xl">
            <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-marigold text-[#2b1d02]"><Icon name={news.icon} className="size-7" /></span>
            <button className="min-w-0 flex-1 text-left" onClick={() => { setNews(null); setView("cart"); }}><span className="block font-display text-base font-bold leading-tight">{news.title}</span><span className="mt-0.5 block text-sm text-muted">{news.body}</span></button>
            <button className="grid size-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-leaf-soft" aria-label="Dismiss" onClick={() => setNews(null)}><Icon name="close" className="size-4" /></button>
          </div>
        )}
        {note && <p key={note.id} className={`rise-in rounded-full px-4 py-2 text-sm font-medium shadow-lg ${note.bad ? "bg-chilli text-paper" : "bg-ink text-paper"}`}>{note.text}</p>}
      </div>
      {conflict && (
        <Dialog title="Start a new cart?" onClose={() => setConflict(null)}>
          <p>Your cart has dishes from {cart?.restaurant?.name ?? "another restaurant"}. One order comes from one kitchen, so adding {conflict.dishes.length === 1 ? conflict.dishes[0].name : "these"} will empty it.</p>
          <div className="mt-5 flex justify-end gap-2">
            <button className="btn-quiet" onClick={() => setConflict(null)}>Keep my cart</button>
            <button className="btn-main" onClick={() => { const c = conflict; setConflict(null); void add(c.dishes, c.after, true); }}>Start new cart</button>
          </div>
        </Dialog>
      )}
    </Ctx.Provider>
  );
}
