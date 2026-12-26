import type { Cart } from "../domain/cart";
import { fixTypo } from "../domain/search";
import type { Decision } from "./intent";
import { effectiveAllergens } from "../domain/constraints";
import { isExplicitYes, onlyRaisesLimit, readStated, wantsAnything } from "./intent";
import type { CallTool, ToolResult } from "./tools";

/**
 * Backup engine: a small rule-based agent on the same MCP tools. It answers when no model can (every free quota
 * spent, or no key set), so the live link never goes dead. The UI labels its replies "basic mode".
 */
export interface Dish { dish_id: string; name: string; price: number; spice_level: number; eta_minutes: number; rating: number; allergens: string[] }
export interface Found { name: string; restaurant_id: string; dishes: Dish[] }
export interface RulesContext { text: string; cart: Cart; pendingConfirmation: string | null; decision: Decision; vocabulary: Set<string>; removed: string[]; offered: Dish[]; lastSeen?: Dish }

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const base = (name: string) => name.replace(/ \(.*\)$/, "");
const NOT_FOOD = /\b[a-z]+ allerg\w*|\b(?:no|without|avoid|allergic to|not?\s+any)\s+[a-z ,]+|\b[a-z]+[ -]free\b|\bjain\b|\bspicy\b/gi;

/** Things people ask for that this catalogue does not sell. Naming them back is kinder than "I didn't get that". */
const OFF_MENU = /\b(pizza|burger|pasta|sandwich|momos?|sushi|shawarma|fries|taco|cake|ice ?cream|coke|pepsi|cola|cold drink|water|juice|coffee|tea|chai|lassi|milkshake|shake|beer)s?\b/i;
const OPTIONS = /\b(?:show|list|options?|menu|restaurants?|kya (?:hai|milega|kya)|dikhao|dikha do|what(?:'s| is)? (?:do you have|all|good|available|there)|what (?:do|can) (?:you|i) (?:have|sell|serve|get|eat|order))\b/i;
const ELSE = /\b(?:something else|anything else|other|another option|different|kuch (?:aur|or)|aur (?:kuch|dikhao)|cheaper|sasta|less expensive|faster|quicker|jaldi)\b/i;
const QUESTION = /\?\s*$|^(?:is|are|does|do|how|what|whats|which|why|can|kitna|kitne|kya)\b/i;
const ABOUT_DISH = /\b(?:spicy|teekha|mild|hot|contains?|allerg\w+|nuts?|peanuts?|dairy|gluten|egg|soy|price|cost|how much|kitna|kitne|how long|safe)\b/;
export const HINGLISH = /\b(?:chahiye|chaiye|kuch|hai|karo|kar ?do|mujhe|khana|bhai|wala|aur|nahi|teekha|se kam|mangwa)\b/i;
const SPICE = ["not spicy", "very mild", "mild", "medium spicy", "spicy", "very spicy"];
const about = (d: { name: string; price: number; spice_level: number; allergens: string[] }, eta: number) =>
  `${d.name} is ₹${d.price}, ${SPICE[d.spice_level]}, and takes about ${eta} min. ${d.allergens.length ? `It contains ${d.allergens.join(", ").replace(/_/g, " ")}.` : "It has no listed allergens."}`;
export const listed = (found: Found[]) => found.slice(0, 3).map((r) => `${r.dishes[0].name} from ${r.name} (₹${r.dishes[0].price}, ${r.dishes[0].eta_minutes} min)`).join("; ");

const NO_ORDERS = "You don't have any orders yet. What would you like to eat?";
export const OVER_LIMIT = "Your cart is above the limit you gave me. Remove something, or raise it, for example \"up to ₹600 is fine\".";

async function preview(call: CallTool, intro = "", max_total?: number) {
  const p = await call("preview_order", max_total ? { max_total } : {});
  // Tool errors are written for a model, so the one a user can run into here gets its own words.
  if (p.error === "OVER_STATED_LIMIT") return OVER_LIMIT;
  if (p.error) return `${intro} ${p.message}`.trim();
  const cart = p.cart as { items: { name: string; quantity: number }[]; total: number; eta_minutes: number; restaurant: { name: string } };
  return `${intro} ${cart.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")} from ${cart.restaurant.name}: ₹${cart.total}, about ${cart.eta_minutes} min. Shall I place the order? Say yes to confirm.`.trim();
}

function offer(r: ToolResult, nobodyHas = "") {
  const alts = (r.alternatives as Found[]).flatMap((x) => x.dishes.slice(0, 1).map((d) => `${d.name} from ${x.name} (₹${d.price}, ${d.eta_minutes} min)`)).slice(0, 3);
  const blocked = r.blocked_for_user as { count: number; reasons: string[] };
  const closed = (r.closed_restaurants ?? []) as string[];
  const cities = (r.other_cities ?? []) as string[];
  const why = blocked.count ? `I can't order that for you: every match ${blocked.reasons.join(" / ")}.` : closed.length ? `The kitchens near you that make that are closed right now (${closed.slice(0, 2).join(", ")}).` : nobodyHas ? `No kitchen in ${r.city} makes ${nobodyHas}${/^(?:healthy|light|sweet)$/.test(nobodyHas) ? " food" : ""} right now.${cities.length ? ` ${cities.length > 1 ? `${cities.slice(0, -1).join(", ")} and ${cities.at(-1)} have it` : `${cities[0]} has it`}, if you change your delivery city.` : ""}` : "I couldn't find an exact match for that.";
  return alts.length ? `${why} ${cities.length ? `In ${r.city}, these` : "These"} are safe for you: ${alts.join("; ")}. Would you like one of them?` : `${why} Could you try a different dish or a higher limit?`;
}

/**
 * "Something under 300" and then "make it two": the user knows two cost more than one, so the limit grows with
 * the quantity and the reply says so. Without this, an order the user asked for could never be placed.
 */
async function changeQuantity(call: CallTool, cart: Cart, dishId: string, quantity: number) {
  const line = cart.lines.find((l) => l.dish.id === dishId)!;
  const r = await call("update_cart_item", { dish_id: dishId, quantity });
  if (r.error) return `${r.message}`;
  const limit = cart.row.max_total;
  if (limit === null || cart.lines.length > 1 || quantity <= line.quantity || Number(r.total) <= limit) return preview(call, "Updated.");
  const each = Math.floor(limit / line.quantity);
  return preview(call, `Updated. I'm taking your ₹${each} limit as per portion.`, each * quantity);
}

/** "Dosa and idli": finds one restaurant that has every dish, because an order comes from one kitchen. */
async function addTogether(parts: { query: string; quantity: number }[], inRestaurant: string | undefined, call: CallTool): Promise<string | null> {
  if (parts.length < 2 || parts.length > 5) return null;
  const found: Found[][] = [];
  for (const p of parts) found.push(((await call("search_restaurants", { query: p.query.slice(0, 120), limit: 20 })).results ?? []) as Found[]);
  if (found.some((f) => !f.length)) return null;
  const shared = found[0].filter((r) => found.every((f) => f.some((x) => x.restaurant_id === r.restaurant_id)));
  const place = inRestaurant ? shared.find((r) => r.restaurant_id === inRestaurant) : shared[0];
  if (!place) return `No single restaurant near you has all of that, and one order comes from one kitchen. Which should I start with: ${parts.map((p) => p.query).join(" or ")}?`;
  for (const [i, f] of found.entries()) {
    const r = await call("add_to_cart", { dish_id: f.find((x) => x.restaurant_id === place.restaurant_id)!.dishes[0].dish_id, quantity: Math.min(parts[i].quantity, 50) });
    if (r.error) return `${r.message}`;
  }
  return preview(call, "Both from one kitchen:".replace("Both", parts.length === 2 ? "Both" : "All"));
}

/** "Seafood biryani" is not a dish here. Say so, then offer the seafood and the biryani, or say which city has them. */
async function eachWord(query: string, city: string, call: CallTool): Promise<string | null> {
  const parts = [...new Set(query.split(" "))];
  if (parts.length < 2 || parts.length > 3 || /\d/.test(query)) return null;
  const here: string[] = [], away: string[] = [];
  for (const word of parts) {
    const r = await call("search_restaurants", { query: word, limit: 5 });
    const [first] = (r.results ?? []) as Found[], cities = (r.other_cities ?? []) as string[];
    if (first) here.push(`for ${word}, ${first.dishes[0].name} from ${first.name} (₹${first.dishes[0].price}, ${first.dishes[0].eta_minutes} min)`);
    else if (cities.length) away.push(`${word} is made in ${cities.slice(0, 2).join(" and ")}`);
  }
  if (!here.length && !away.length) return null;
  const elsewhere = away.length ? ` No kitchen in ${city} has ${away.length > 1 ? "either" : "the other"}: ${away.join(", and ")}. You can change your delivery city in Browse.` : "";
  return `No single dish here is ${query}.${here.length ? ` But ${here.join("; ")}.` : ""}${elsewhere}${here.length ? " Would you like one of them?" : " Or tell me something else you feel like."}`;
}

export async function runRules(ctx: RulesContext, call: CallTool): Promise<string> {
  const { text, cart, vocabulary } = ctx;
  const t = text.toLowerCase();
  const said = readStated(text);
  const hinglish = HINGLISH.test(text);
  // "Is it spicy?" asks about a dish; it does not ask for a spicy one.
  if (/^(?:is|are|how|kya|does)\b.*\b(?:spicy|teekha|tikha|mild)\b/.test(t)) said.min_spice = said.max_spice = null;
  const inCart = cart.lines.map((l) => l.dish);
  const mentioned = (s: string) => inCart.find((d) => words(base(d.name)).some((w) => w.length > 2 && words(s).includes(w)));
  const note = ctx.removed.length ? `I removed ${ctx.removed.join(", ")} because of what you avoid. ` : "";

  const asQuery = (part: string) => words(part.toLowerCase().replace(NOT_FOOD, " ")).flatMap((w) => {
    if (vocabulary.has(w) || vocabulary.has(w.replace(/s$/, ""))) return [w];
    return fixTypo(w, vocabulary) ?? [];
  }).join(" ");
  if (ctx.decision.mode === "chat") return note + ctx.decision.reply + (inCart.length ? ` ${inCart.length === 1 ? `${inCart[0].name} is` : "Your dishes are"} still in your cart.` : "");
  if (isExplicitYes(text)) {
    if (!ctx.pendingConfirmation && !inCart.length && ctx.offered[0]) {
      const r = await call("add_to_cart", { dish_id: ctx.offered[0].dish_id });
      return r.error ? `${r.message}` : preview(call, "Good choice:");
    }
    if (!ctx.pendingConfirmation) return inCart.length ? preview(call, "Here is your cart first:") : "There is nothing to confirm yet. What would you like to eat?";
    const r = await call("place_order", { confirmation_id: ctx.pendingConfirmation });
    if (r.error) return preview(call, `${r.message}`);
    if (r.status === "NEEDS_SECOND_CONFIRMATION") return `Just checking once more, because ${(r.reasons as string[]).join(" and ")}. Should I still place it? Say yes to confirm.`;
    const o = r.order as { order_id: string; eta_minutes: number; total: number };
    return `Done! Your order is placed: ₹${o.total}, arriving in about ${o.eta_minutes} minutes. I'll keep you posted here.`;
  }
  if (/\bcancel\b/.test(t) && /\border\b/.test(t) && ctx.pendingConfirmation) return "Okay, nothing has been ordered. What should I change?"; // the preview, not an earlier order
  if (/\bcancel\b/.test(t) && /\border\b/.test(t)) {
    const r = await call("cancel_order");
    return r.error === "NOT_FOUND" ? NO_ORDERS : r.error ? `${r.message}` : "Your order is cancelled.";
  }
  if (/\b(track|where|status|kahan)\b/.test(t) || (!inCart.length && /\bhow (?:long|much time)\b|\bkitni der\b/.test(t))) {
    const r = await call("track_order");
    return r.error === "NOT_FOUND" ? NO_ORDERS : r.error ? `${r.message}` : `Your order from ${r.restaurant_name} is ${String(r.status).toLowerCase().replace(/_/g, " ")}. The ride and cooking take about ${r.eta_minutes} min in all.`;
  }
  if (!inCart.length && /\bmy cart\b/.test(t) && !/\b(?:add|put)\b/.test(t)) return "Your cart is empty. What would you like?";
  if (/\b(clear|empty)\b.*\bcart\b/.test(t)) { await call("clear_cart"); return "Your cart is empty. What would you like instead?"; }
  if (/\b(?:last|previous) order\b|\breorder\b/.test(t)) {
    const last = ((await call("get_past_orders")).recent_orders as { items: { dish_id: string; quantity: number }[] }[] | undefined)?.[0];
    if (!last) return "You haven't ordered anything yet. What would you like today?";
    for (const i of last.items) {
      const r = await call("add_to_cart", { dish_id: i.dish_id, quantity: i.quantity });
      if (r.error) return `${r.message}`;
    }
    return preview(call, "Same as last time:");
  }
  if (/\b(usual|last time|same as before)\b/.test(t)) {
    const r = await call("get_past_orders", { restaurant: t.match(/from ([a-z0-9 ']+)/)?.[1]?.trim() });
    const u = (r.usuals as { dish_id: string; name: string; is_open: boolean }[] | undefined)?.find((x) => x.is_open);
    if (!u) return "I don't have a usual for you there yet. What would you like today?";
    const added = await call("add_to_cart", { dish_id: u.dish_id });
    return added.error ? `${added.message}` : preview(call, "Your usual:");
  }
  if (/\b(?:tomorrow|schedule)\b/.test(t)) return "I can only order for right now, not for later. Shall I find something you can have today?";
  if (ctx.decision.mode === "ask") return note + (hinglish ? `Zaroor! Kuch teekha, kuch kam teekha, ya ${/dessert/.test(ctx.decision.question) ? "meetha" : /biryani/.test(ctx.decision.question) ? "biryani" : "jaldi wala"}?` : ctx.decision.question);
  if (/^(?:(?:actually|ok|okay|hmm|oh)[\s,]+)*(?:no|nope|nahi|not now|not yet|cancel|wait|hold on|stop)\b/.test(t) && words(t).length <= 3 && !words(t).some((w) => vocabulary.has(w))) return "Okay, nothing has been ordered. What should I change?";

  if (/\bchange\b.*\baddress\b/.test(t)) return "You can change your address in your profile. The delivery time updates by itself.";
  if (said.quantity === 0) return inCart.length ? runRules({ ...ctx, text: `remove ${t.replace(/\b0\b/, "")}` }, call) : "How many would you like? I can add 1 to 50 of a dish.";
  if (/\b(?:add|order|want|get|make it|send)\s+\d{3,}\b(?!\s*(?:rs|rupee|₹|min|g\b|ml))/.test(t)) return "I can order at most 50 of one dish. How many would you like?";

  // "I don't want dosa", "anything but South Indian": a request for everything else, never for that dish.
  const refused = said.avoid.length ? undefined : t.replace(/[’`]/g, "'").match(/\b(?:do(?:n'?t| not) (?:want|like)|(?:any|every)thing (?:but|except)|except|other than|not|no)\s+(?:a |an |any |the )?([a-z ]+)/)?.[1];
  const unwanted = words(refused ?? "").filter((w) => vocabulary.has(w));
  if (unwanted.length) {
    const held = inCart.find((d) => words(d.name).some((w) => unwanted.includes(w)));
    if (held) return runRules({ ...ctx, text: `remove ${base(held.name)}` }, call);
    const f = await call("search_restaurants", { limit: 20 });
    const left = ((f.results ?? []) as (Found & { cuisine: string })[]).filter((r) => ![...words(r.dishes[0].name), ...words(r.cuisine)].some((w) => unwanted.includes(w)));
    return left.length ? `No ${unwanted.join(" ")}, got it. You could have ${listed(left)}. Which one?` : "That leaves nothing open near you. Is there a dish you'd like instead?";
  }

  if (inCart.length) {
    // "I'm allergic to dairy" on its own is a fact about the user. It must not order anything more.
    if ((said.avoid.length || said.diet) && !/\b(?:add|order|get|send)\b/.test(t) && !asQuery(t) && said.max_total === null && said.min_spice === null && said.max_spice === null && !QUESTION.test(t))
      return note + (await preview(call, ctx.removed.length ? "Still in your cart:" : "Noted. Your cart already fits that:"));
    if (/\b(?:another|other|different) (?:restaurant|place|kitchen)\b/.test(t)) {
      const now = inCart[inCart.length - 1];
      const f = await call("search_restaurants", { query: base(now.name), limit: 8 });
      const others = ((f.results ?? []) as Found[]).filter((r) => r.restaurant_id !== cart.restaurant?.id);
      return others.length ? `${base(now.name)} is also available here: ${listed(others)}. Tap Add on one you like. Your cart stays as it is until then.` : `No other kitchen open near you has ${base(now.name)}. Your cart is unchanged.`;
    }
    // "make it two and add an idli": change the first, then carry on with the rest.
    const both = t.match(/^(.*\b(?:make|only|just)\b.*?)\s*(?:,|\band\b|\baur\b)\s*(add\b.*)$/);
    const first = both && readStated(both[1]).quantity;
    if (first) {
      const r = await call("update_cart_item", { dish_id: (mentioned(both[1]) ?? inCart[inCart.length - 1]).id, quantity: first });
      return r.error ? `${r.message}` : runRules({ ...ctx, text: both[2] }, call);
    }
    if (/\b(remove|drop|hata)\b/.test(t)) {
      const d = mentioned(t) ?? (inCart.length === 1 && !words(t).some((w) => vocabulary.has(w)) ? inCart[0] : undefined);
      if (!d && words(t).some((w) => vocabulary.has(w))) return `That isn't in your cart, so nothing changed. You have ${inCart.map((x) => x.name).join(", ")}.`;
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
        .filter((d) => cart.row.max_total === null || cart.total + (d.price - old.price) * line.quantity <= cart.row.max_total)
        .sort((a, b) => b.rating - a.rating)[0];
      if (!pick) return `I couldn't find a fitting swap in this restaurant that is safe for you${cart.row.max_total !== null ? ` and within ₹${cart.row.max_total}` : ""}. Shall I look at other restaurants instead?`;
      const added = await call("add_to_cart", { dish_id: pick.dish_id, quantity: line.quantity });
      if (added.error) return `${added.message}`;
      await call("update_cart_item", { dish_id: old.id, quantity: 0 });
      return preview(call, `Swapped ${base(old.name)} for ${pick.name} (spice ${pick.spice_level}/5).`);
    }
    if (said.quantity && /\b(make|only|just|total|quantity|kar)\b/.test(t)) {
      const d = mentioned(t) ?? inCart[inCart.length - 1];
      return changeQuantity(call, cart, d.id, said.quantity);
    }
    if (/^(?:ek aur|(?:one|1) more|another(?: one)?|add (?:one|another)(?: more)?|same again|double it)[\s.!]*$/.test(t) || /^\d{1,2}$/.test(t)) {
      const line = cart.lines[cart.lines.length - 1];
      return changeQuantity(call, cart, line.dish.id, /^\d+$/.test(t) ? Number(t) : /double/.test(t) ? line.quantity * 2 : line.quantity + 1);
    }
    if (/\b(cart|total|preview|checkout|bill)\b|\bhow (?:long|much time)\b/.test(t)) return preview(call);
    if (onlyRaisesLimit(text)) return preview(call, "Got it, new limit noted.");
  }
  if (ELSE.test(t) && (inCart.length || (ctx.offered[0] && !asQuery(t)))) {
    const now = inCart[inCart.length - 1] ?? ctx.offered[0];
    const f = await call("search_restaurants", {
      ...(/cheap|sasta|less exp/.test(t) && { max_price: Math.max(1, now.price - 1), sort: "best" }), ...(/fast|quick|jaldi/.test(t) && { sort: "eta" }), limit: 8,
    });
    const others = ((f.results ?? []) as Found[]).filter((r) => base(r.dishes[0].name) !== base(now.name));
    return others.length ? `You could have ${listed(others)}. ${inCart.length ? `Tap Add on one you like. ${now.name} stays in your cart until you do.` : "Which one?"}` : `I couldn't find anything that fits better than ${now.name}. Want to change the price or time?`;
  }

  const nth = /\b(?:first|1st|pehla|that one|suggestion)\b/.test(t) ? 0 : /\b(?:second|2nd|doosra|dusra)\b/.test(t) ? 1 : /\b(?:third|3rd|teesra)\b/.test(t) ? 2 : -1;
  if (ctx.offered[nth]) {
    const r = await call("add_to_cart", { dish_id: ctx.offered[nth].dish_id, quantity: Math.min(said.quantity ?? 1, 50) });
    return r.error ? `${r.message}` : note + (await preview(call, "Good choice:"));
  }

  if (nth >= 0 && inCart.length && words(t).length <= 5) return preview(call, nth ? "I only suggested one dish." : "");

  const from = text.match(/\bfrom\s+([^,.!?]+)/i)?.[1];
  const query = from ? `${asQuery(t.slice(0, t.search(/\bfrom\s/)))} ${from}`.trim() : asQuery(t);
  if (ctx.removed.length && !query && !inCart.length) {
    const f = await call("search_restaurants", { limit: 8 });
    return `${note}These are safe for you: ${listed((f.results ?? []) as Found[])}. Would you like one of them?`;
  }
  const sort = /\b(?:cheapest|sabse sasta)\b/.test(t) ? "price" : /\b(?:best|top|highest)[ -]rated\b/.test(t) ? "rating" : /\b(?:fastest|quickest)\b/.test(t) ? "eta" : undefined;
  const hasLimit = !!sort || said.max_total !== null || said.max_eta !== null || said.min_spice !== null || said.max_spice !== null || said.diet !== null || said.avoid.length > 0;
  // An unfiltered search would "find" some dish for any message at all. Only do that when the user wants a pick.
  const browsing = OPTIONS.test(t);
  const missing = query ? undefined : /🍕/u.test(text) ? "pizza" : /🍔/u.test(text) ? "burger" : t.match(OFF_MENU)?.[0];
  if (missing || (browsing && !query && !hasLimit)) {
    const f = await call("search_restaurants", { limit: 8 });
    return `${missing ? `There is no ${missing} on Twiggy right now, sorry.` : "Here is some of what's open near you, all safe for you."} You could have ${listed((f.results ?? []) as Found[])}.${inCart.length ? "" : " Tell me which one, or name a dish or cuisine."}`;
  }
  const asksSafety = /^(?:is|are|does)\b/.test(t) && said.avoid.length > 0 && !!query;
  const asksAboutDish = QUESTION.test(t) && (!hasLimit || asksSafety) && !/\b(?:can|could|may) (?:i|we|you) (?:have|get|order|please)|\bget me\b/.test(t);
  if (asksAboutDish) {
    const line = cart.lines.find((l) => l.dish.id === mentioned(t)?.id) ?? (query ? undefined : cart.lines[cart.lines.length - 1]);
    if (line && ABOUT_DISH.test(t)) return about({ ...line.dish, allergens: effectiveAllergens(line.dish) }, cart.eta);
    if (!line && !query && ctx.lastSeen && ABOUT_DISH.test(t)) return about(ctx.lastSeen, ctx.lastSeen.eta_minutes);
  }
  if (!query && !hasLimit && !wantsAnything(text)) return `${note}I'm best with food, and I couldn't spot a dish there. Try a dish name, a cuisine, "spicy under ₹300", or "show me options".`;
  const quantity = Math.min(said.quantity ?? 1, 50);
  const found = await call("search_restaurants", {
    ...(query && { query: query.slice(0, 120) }),
    ...(sort && { sort }),
    ...(said.max_total !== null && { max_price: Math.max(1, Math.floor(said.max_total / quantity)) }),
    ...(said.max_eta !== null && { max_eta_minutes: said.max_eta }),
    ...(said.min_spice !== null && { min_spice: said.min_spice }),
    ...(said.max_spice !== null && { max_spice: said.max_spice }),
  });
  if (found.error) return `${found.message}`;
  const results = found.results as Found[];
  if (!results.length) {
    const pair = await addTogether(text.split(/\s*(?:,|&|\+|\band\b|\baur\b|\bwith\b|\s(?=\d{1,2} [a-z]))\s*/i).map((p) => ({ query: asQuery(p), quantity: readStated(p).quantity ?? 1 })).filter((p) => p.query), cart.restaurant?.id, call);
    const apart = pair || hasLimit || from || /\bor\b/.test(t) || (found.blocked_for_user as { count: number }).count || (found.closed_restaurants as string[]).length || (found.other_cities as string[]).length ? null : await eachWord(query, String(found.city), call);
    return note + (pair ?? apart ?? offer(found, hasLimit || from || /\bor\b/.test(t) ? "" : query));
  }
  const best = results[0].dishes[0];
  if (asksAboutDish) return `${about(best, best.eta_minutes)} That's the one from ${results[0].name}. I haven't added it.${inCart.length ? "" : " Want it?"}`;
  if (browsing) return `You could have ${listed(results)}.${inCart.length ? "" : " Which one?"}`;
  const top = (results.find((r) => r.restaurant_id === cart.restaurant?.id) ?? results[0]).dishes[0];
  const added = await call("add_to_cart", { dish_id: top.dish_id, quantity });
  if (added.error === "DIFFERENT_RESTAURANT") return `${top.name} is not on the menu at ${cart.restaurant!.name}, and one order comes from one kitchen. To switch, tap Add on a dish below. Your cart stays as it is until then.`;
  if (added.error) return `${added.message}`;
  if (inCart.length && said.max_total !== null && Number(added.total) > said.max_total) {
    // The pick fits the limit alone, but not on top of what was already in the cart. Put the cart back.
    await call("update_cart_item", { dish_id: top.dish_id, quantity: cart.lines.find((l) => l.dish.id === top.dish_id)?.quantity ?? 0 });
    return note + (await preview(call, `${top.name} (₹${top.price}) fits, but with the rest of your cart it comes to ₹${added.total}, above ₹${said.max_total}. I left your cart as it was:`));
  }
  return note + (await preview(call, "Here is what I found:"));
}
