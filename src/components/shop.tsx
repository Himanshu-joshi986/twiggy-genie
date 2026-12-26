"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, messageOf, type CartData, type HistoryData, type OrderData, type User } from "./api";
import { Dialog } from "./ui";

export type View = "chat" | "browse" | "cart" | "orders";
export interface PickedDish { dish_id: string; name: string; quantity?: number }

interface Shop {
  user: User; cart: CartData | null; order: OrderData | null; busy: boolean; view: View;
  setBusy: (b: boolean) => void; setView: (v: View) => void; setCart: (c: CartData) => void; setOrder: (o: OrderData) => void;
  refreshCart: () => void; toast: (text: string, bad?: boolean) => void;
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
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<View>("chat");
  const [note, setNote] = useState<{ text: string; bad?: boolean; id: number } | null>(null);
  const [conflict, setConflict] = useState<{ dishes: PickedDish[]; after?: () => void } | null>(null);
  const sayFn = useRef<((t: string) => void) | null>(null);

  const refreshCart = useCallback(() => { api<CartData>("/api/cart").then(setCart, () => {}); }, []);
  const toast = useCallback((text: string, bad?: boolean) => setNote({ text, bad, id: Date.now() }), []);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(null), 4500); return () => clearTimeout(t); }, [note]);

  useEffect(() => {
    refreshCart();
    api<HistoryData>("/api/orders").then(({ recent_orders: [o] }) => { if (o && o.status !== "DELIVERED" && o.status !== "CANCELLED") setOrder(o); }, () => {});
    // Friends on a group link, or Claude over MCP, can change this cart too.
    const t = setInterval(() => { if (!document.hidden) refreshCart(); }, 10_000);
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
    user, cart, order, busy, view, setBusy, setView, setCart, setOrder, refreshCart, toast, add,
    say: (t) => { setView("chat"); sayFn.current?.(t); }, onSay: (fn) => { sayFn.current = fn; },
  }), [user, cart, order, busy, view, refreshCart, toast, add]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-20 z-20 flex justify-center px-4">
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
