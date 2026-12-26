import type { Cart } from "../domain/cart";
import type { Decision } from "./intent";
import { isExplicitYes, readStated } from "./intent";
import type { CallTool, ToolResult } from "./tools";

/**
 * Backup engine: a small rule-based agent on the same MCP tools. It answers when no model can (every free quota
 * spent, or no key set), so the live link never goes dead. The UI labels its replies "basic mode".
 */
interface Dish { dish_id: string; name: string; price: number; spice_level: number; eta_minutes: number; rating: number }
interface Found { name: string; restaurant_id: string; dishes: Dish[] }
export interface RulesContext { text: string; cart: Cart; pendingConfirmation: string | null; decision: Decision; vocabulary: Set<string>; removed: string[]; offered: string[] }

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const base = (name: string) => name.replace(/ \(.*\)$/, "");
const NOT_FOOD = /\b(?:no|without|avoid|allergic to|not?\s+any)\s+[a-z ,]+|\b[a-z]+[ -]free\b|\bjain\b|\bspicy\b/gi;

export const OVER_LIMIT = "Your cart is above the limit you gave me. Remove something, or tell me a new limit.";

async function preview(call: CallTool, intro = "") {
  const p = await call("preview_order");
  // Tool errors are written for a model, so the one a user can run into here gets its own words.
  if (p.error === "OVER_STATED_LIMIT") return OVER_LIMIT;
  if (p.error) return `${intro} ${p.message}`.trim();
  const cart = p.cart as { items: { name: string; quantity: number }[]; total: number; eta_minutes: number; restaurant: { name: string } };
  return `${intro} ${cart.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")} from ${cart.restaurant.name}: ₹${cart.total}, about ${cart.eta_minutes} min. Shall I place the order? Say yes to confirm.`.trim();
}

function offer(r: ToolResult) {
  const alts = (r.alternatives as Found[]).flatMap((x) => x.dishes.slice(0, 1).map((d) => `${d.name} from ${x.name} (₹${d.price}, ${d.eta_minutes} min)`)).slice(0, 3);
  const blocked = r.blocked_for_user as { count: number; reasons: string[] };
  const why = blocked.count ? `I can't order that for you: every match ${blocked.reasons.join(" / ")}.` : "I couldn't find an exact match for that.";
  return alts.length ? `${why} These are safe for you: ${alts.join("; ")}. Would you like one of them?` : `${why} Could you try a different dish or a higher limit?`;
}

export async function runRules(ctx: RulesContext, call: CallTool): Promise<string> {
  const { text, cart, vocabulary } = ctx;
  const t = text.toLowerCase();
  const said = readStated(text);
  const inCart = cart.lines.map((l) => l.dish);
  const mentioned = (s: string) => inCart.find((d) => words(base(d.name)).some((w) => w.length > 2 && words(s).includes(w)));
  const note = ctx.removed.length ? `I removed ${ctx.removed.join(", ")} because of what you avoid. ` : "";

  if (isExplicitYes(text)) {
    if (!ctx.pendingConfirmation) return inCart.length ? preview(call, "Here is your cart first:") : "There is nothing to confirm yet. What would you like to eat?";
    const r = await call("place_order", { confirmation_id: ctx.pendingConfirmation });
    if (r.error) return preview(call, `${r.message}`);
    if (r.status === "NEEDS_SECOND_CONFIRMATION") return `Just checking once more, because ${(r.reasons as string[]).join(" and ")}. Should I still place it? Say yes to confirm.`;
    const o = r.order as { order_id: string; eta_minutes: number; total: number };
    return `Done! Your order is placed: ₹${o.total}, arriving in about ${o.eta_minutes} minutes. I'll keep you posted here.`;
  }
  if (/\bcancel\b/.test(t) && /\border\b/.test(t) && !inCart.length) {
    const r = await call("cancel_order");
    return r.error ? `${r.message}` : "Your order is cancelled.";
  }
  if (/\b(track|where|status|kahan)\b/.test(t)) {
    const r = await call("track_order");
    return r.error ? `${r.message}` : `Your order from ${r.restaurant_name} is ${String(r.status).toLowerCase().replace(/_/g, " ")}.`;
  }
  if (/\b(clear|empty)\b.*\bcart\b/.test(t)) { await call("clear_cart"); return "Your cart is empty. What would you like instead?"; }
  if (/\b(usual|last time|same as before)\b/.test(t)) {
    const r = await call("get_past_orders", { restaurant: t.match(/from ([a-z0-9 ']+)/)?.[1]?.trim() });
    const u = (r.usuals as { dish_id: string; name: string; is_open: boolean }[] | undefined)?.find((x) => x.is_open);
    if (!u) return "I don't have a usual for you there yet. What would you like today?";
    const added = await call("add_to_cart", { dish_id: u.dish_id });
    return added.error ? `${added.message}` : preview(call, "Your usual:");
  }
  if (ctx.decision.mode === "ask") return note + ctx.decision.question;
  if (/^(no|nope|nahi|not now|cancel)\b/.test(t) && words(t).length <= 3) return "Okay, nothing has been ordered. What should I change?";
  if (/^(hi|hello|hey|namaste)\b/.test(t) && words(t).length <= 3) return "Hi! Tell me what you feel like eating, for example \"something spicy under ₹300\".";

  if (inCart.length) {
    if (/\b(remove|drop|hata)\b/.test(t)) {
      const d = mentioned(t) ?? (inCart.length === 1 ? inCart[0] : undefined);
      if (!d) return "Which dish should I remove?";
      await call("update_cart_item", { dish_id: d.id, quantity: 0 });
      return inCart.length === 1 ? "Removed. Your cart is empty now. What would you like instead?" : preview(call, `Removed ${d.name}.`);
    }
    if (/\b(swap|replace|change|instead|less spicy|spicier)\b/.test(t)) {
      const [from, to = ""] = t.split(/\b(?:for|with|to)\b/);
      const old = mentioned(from) ?? inCart[inCart.length - 1];
      const line = cart.lines.find((l) => l.dish.id === old.id)!;
      const menu = await call("get_menu", { restaurant_id: old.restaurant_id, only_allowed: true });
      const want = words(to).filter((w) => vocabulary.has(w));
      const pick = ((menu.dishes ?? []) as Dish[])
        .filter((d) => base(d.name) !== base(old.name))
        .filter((d) => (/less spicy|mild|kam/.test(t) ? d.spice_level < old.spice_level : /spicier|more spicy/.test(t) ? d.spice_level > old.spice_level : true))
        .filter((d) => !want.length || want.some((w) => words(d.name).includes(w)))
        .sort((a, b) => b.rating - a.rating)[0];
      if (!pick) return "I couldn't find a fitting swap in this restaurant that is safe for you. Shall I look at other restaurants instead?";
      const added = await call("add_to_cart", { dish_id: pick.dish_id, quantity: line.quantity });
      if (added.error) return `${added.message}`;
      await call("update_cart_item", { dish_id: old.id, quantity: 0 });
      return preview(call, `Swapped ${base(old.name)} for ${pick.name} (spice ${pick.spice_level}/5).`);
    }
    if (said.quantity && /\b(make|only|just|total|quantity|kar)\b/.test(t)) {
      const d = mentioned(t) ?? inCart[inCart.length - 1];
      const r = await call("update_cart_item", { dish_id: d.id, quantity: said.quantity });
      return r.error ? `${r.message}` : preview(call, "Updated.");
    }
    if (/\b(cart|total|preview|checkout)\b/.test(t)) return preview(call);
  }

  const nth = /\b(?:first|1st|pehla|that one|suggestion)\b/.test(t) ? 0 : /\b(?:second|2nd|doosra|dusra)\b/.test(t) ? 1 : /\b(?:third|3rd|teesra)\b/.test(t) ? 2 : -1;
  if (ctx.offered[nth]) {
    const r = await call("add_to_cart", { dish_id: ctx.offered[nth], quantity: Math.min(said.quantity ?? 1, 50) });
    return r.error ? `${r.message}` : note + (await preview(call, "Good choice:"));
  }

  const from = text.match(/\bfrom\s+([^,.!?]+)/i)?.[1];
  const query = from ?? words(t.replace(NOT_FOOD, " ")).filter((w) => vocabulary.has(w) || vocabulary.has(w.replace(/s$/, ""))).join(" ");
  const quantity = Math.min(said.quantity ?? 1, 50);
  const found = await call("search_restaurants", {
    ...(query && { query: query.slice(0, 120) }),
    ...(said.max_total !== null && { max_price: Math.max(1, Math.floor(said.max_total / quantity)) }),
    ...(said.max_eta !== null && { max_eta_minutes: said.max_eta }),
    ...(said.min_spice !== null && { min_spice: said.min_spice }),
    ...(said.max_spice !== null && { max_spice: said.max_spice }),
  });
  if (found.error) return `${found.message}`;
  const results = found.results as Found[];
  if (!results.length) return note + offer(found);
  const top = (results.find((r) => r.restaurant_id === cart.restaurant?.id) ?? results[0]).dishes[0];
  const added = await call("add_to_cart", { dish_id: top.dish_id, quantity });
  if (added.error === "DIFFERENT_RESTAURANT") return `${top.name} is from another restaurant, and one order can only come from one. Say "clear cart" if you want to switch.`;
  if (added.error) return `${added.message}`;
  if (inCart.length && said.max_total !== null && Number(added.total) > said.max_total) {
    // The pick fits the limit alone, but not on top of what was already in the cart. Put the cart back.
    await call("update_cart_item", { dish_id: top.dish_id, quantity: cart.lines.find((l) => l.dish.id === top.dish_id)?.quantity ?? 0 });
    return note + (await preview(call, `${top.name} (₹${top.price}) fits, but with the rest of your cart it comes to ₹${added.total}, above ₹${said.max_total}. I left your cart as it was:`));
  }
  return note + (await preview(call, "Here is what I found:"));
}
