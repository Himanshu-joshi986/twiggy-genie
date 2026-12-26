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
