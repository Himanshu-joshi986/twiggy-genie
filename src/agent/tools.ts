import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { Db } from "../lib/db";
import type { User } from "../domain/types";
import { createTwiggyServer } from "../mcp/server";
import { isExplicitYes } from "./intent";

export type ToolResult = Record<string, unknown> & { error?: string; message?: string };
export type CallTool = (name: string, args?: Record<string, unknown>) => Promise<ToolResult>;

/** previewShown: whether the last thing Genie said was a preview, so that a "yes" is an answer to it. */
interface Turn { userText: string; startedAt: Date; previewShown?: boolean }

const drop = (o: Record<string, unknown>, keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));

/** Search results are read by a model on a small token budget: keep what helps it choose, drop the rest. */
function slim(name: string, r: ToolResult): ToolResult {
  if (name !== "search_restaurants" && name !== "get_menu") return r;
  const dish = (d: Record<string, unknown>) => drop(d, d.allowed ? ["allowed", "blocked_reasons", "prep_minutes", "jain_friendly"] : ["prep_minutes", "jain_friendly"]);
  const place = (x: Record<string, unknown>) => ({ ...drop(x, ["about", "city", "price_band", "distance_km", "open_hours", "travel_minutes"]), dishes: (x.dishes as Record<string, unknown>[]).map(dish) });
  if (name === "get_menu") return { ...r, dishes: (r.dishes as Record<string, unknown>[]).map(dish) };
  return { ...r, results: (r.results as Record<string, unknown>[]).map(place), alternatives: (r.alternatives as Record<string, unknown>[]).map(place) };
}

interface SeenDish { dish_id: string; name: string; price: number; spice_level: number; eta_minutes: number; allergens?: string[]; allowed?: boolean; blocked_reasons?: string[] }
const dishLine = (d: SeenDish) => `${d.dish_id} ${d.name} ₹${d.price} spice ${d.spice_level} ${d.eta_minutes}min${d.allergens?.length ? ` has ${d.allergens.join("/")}` : ""}`;

/** What the model reads. Free tiers allow a few thousand tokens a minute, and raw JSON results would eat most of that. */
export function compact(name: string, r: ToolResult): string {
  if (r.error) return `ERROR ${r.error}: ${r.message}`;
  type Place = { restaurant_id: string; name: string; dishes: SeenDish[] };
  const places = (list: Place[]) => list.slice(0, 4).map((p) => `${p.name} [${p.restaurant_id}]: ${p.dishes.slice(0, 3).map(dishLine).join("; ")}`).join("\n");
  if (name === "search_restaurants") {
    const s = r as unknown as { results: Place[]; alternatives: Place[]; blocked_for_user: { count: number; reasons: string[] }; closed_restaurants: string[]; note: string };
    return [`Every dish below is safe for this user's own allergies and diet; "has" is only information.`, s.results.length ? `RESULTS\n${places(s.results)}` : `RESULTS none\nALTERNATIVES\n${places(s.alternatives)}`,
      s.blocked_for_user.count && !s.results.length ? `Unsafe for this user: ${s.blocked_for_user.reasons.join("; ")}` : "", s.closed_restaurants.length ? `Closed: ${s.closed_restaurants.join(", ")}` : "", s.note].filter(Boolean).join("\n");
  }
  if (name === "get_menu") {
    const m = r as unknown as { restaurant: { name: string; is_open: boolean }; dishes: SeenDish[] };
    const no = m.dishes.filter((d) => d.allowed === false);
    return `${m.restaurant.name}${m.restaurant.is_open ? "" : " (CLOSED)"}\n${m.dishes.filter((d) => d.allowed !== false).map(dishLine).join("\n")}${no.length ? `\nNOT ALLOWED: ${no.map((d) => `${d.name} (${d.blocked_reasons?.join(", ")})`).join("; ")}` : ""}`;
  }
  const cart = (name === "preview_order" ? r.cart : r) as { items?: { dish_id: string; name: string; quantity: number }[]; total?: number; eta_minutes?: number; warnings?: string[] };
  if (cart?.items) return `${name === "preview_order" ? "PREVIEW SHOWN" : "CART"}: ${cart.items.map((i) => `${i.quantity} x ${i.name} [${i.dish_id}]`).join(", ") || "empty"}. Total ₹${cart.total}, ${cart.eta_minutes} min.${cart.warnings?.length ? ` ${cart.warnings.join(" ")}` : ""}`;
  return JSON.stringify(r);
}

/**
 * Genie is an ordinary MCP client of the same server that Claude or Cursor connects to, over an in-memory
 * transport to save a network hop. It adds one rule that only Twiggy's own chat can enforce, because only
 * here do we see the user's words: no order without a real "yes" to a preview shown in an earlier turn.
 */
export async function connectTools(db: Db, user: User, turn: Turn) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = createTwiggyServer(db, user);
  const client = new Client({ name: "genie", version: "1.0.0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  const { tools } = await client.listTools();

  const call: CallTool = async (name, args = {}) => {
    if (name === "place_order") {
      const refused = await refuseWithoutConsent(db, user, turn, String(args.confirmation_id ?? ""));
      if (refused) return refused;
    }
    const r = await client.callTool({ name, arguments: args });
    const text = (r.content as { type: string; text?: string }[])[0]?.text ?? "";
    if (!r.isError) return slim(name, r.structuredContent as ToolResult);
    try {
      return JSON.parse(text) as ToolResult;
    } catch {
      return { error: "INVALID_INPUT", message: text }; // schema validation errors are plain text
    }
  };
  return { tools, call, close: () => client.close() };
}

async function refuseWithoutConsent(db: Db, user: User, turn: Turn, confirmationId: string): Promise<ToolResult | null> {
  if (!isExplicitYes(turn.userText))
    return { error: "USER_HAS_NOT_CONFIRMED", message: "Not ordered. The user's last message is not a clear yes. Show the preview and wait for them to say yes." };
  if (turn.previewShown === false)
    return { error: "USER_HAS_NOT_CONFIRMED", message: "Not ordered. The user's yes answers something else you said, not the preview. Show the preview and ask again." };
  const { rows } = await db.query("select 1 from confirmations where id = $1 and user_id = $2 and created_at < $3", [confirmationId, user.id, turn.startedAt]);
  if (!rows.length)
    return { error: "USER_HAS_NOT_CONFIRMED", message: "Not ordered. This preview is newer than the user's yes, so they have not agreed to it. Show it and ask again." };
  return null;
}
