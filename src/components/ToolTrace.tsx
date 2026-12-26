"use client";
import type { DynamicToolUIPart } from "ai";
import type { GenieMeta } from "@/agent/genie";
import { rupees } from "./api";

type Out = Record<string, never> & { error?: string; message?: string };

/** Tool errors are written for the model. People get the short version; the full text is inside the details. */
const REFUSED: Record<string, string> = {
  ALLERGEN_BLOCKED: "Blocked: contains something you are allergic to", DIET_BLOCKED: "Blocked: does not fit your diet", RESTAURANT_CLOSED: "That restaurant is closed",
  OUT_OF_DELIVERY_AREA: "That restaurant does not deliver to you", DIFFERENT_RESTAURANT: "Your cart already has another restaurant's dishes", CART_EMPTY: "The cart is empty",
  OVER_STATED_LIMIT: "Stopped: above the limit you set", CART_CHANGED: "The cart changed since the preview", USER_HAS_NOT_CONFIRMED: "Stopped: waiting for your yes", CANNOT_CANCEL: "Too late to cancel",
  CONFIRMATION_EXPIRED: "The preview expired", CONFIRMATION_USED: "That preview was already used", NOT_FOUND: "Nothing found",
};

function describe(name: string, input: Record<string, unknown>, out: Out | undefined): string {
  const o = out as unknown as Record<string, any> | undefined; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (o?.error) return REFUSED[o.error] ?? "That step did not work";
  switch (name) {
    case "search_restaurants": {
      const f = [input.query && `"${input.query}"`, input.cuisine, input.max_price && `up to ₹${input.max_price}`, input.max_eta_minutes && `within ${input.max_eta_minutes} min`, input.min_spice && `spice ${input.min_spice}+`, input.max_spice !== undefined && `spice up to ${input.max_spice}`].filter(Boolean).join(", ");
      if (!o) return `Searching ${f || "all restaurants"}`;
      const blocked = o.blocked_for_user.count ? `, ${o.blocked_for_user.count} hidden as unsafe for you` : "";
      return `Searched ${f || "all restaurants"}: ${o.total_matches} ${o.total_matches === 1 ? "match" : "matches"}${blocked}`;
    }
    case "get_menu": return o ? `Read the menu of ${o.restaurant.name}` : "Reading the menu";
    case "add_to_cart": return o ? `Updated the cart: ${rupees(o.total)}` : "Adding to the cart";
    case "update_cart_item": return o ? `Changed the cart: ${rupees(o.total)}` : "Changing the cart";
    case "clear_cart": return "Emptied the cart";
    case "view_cart": return "Checked the cart";
    case "preview_order": return "Checked diet, allergies, budget and opening status";
    case "place_order": return !o ? "Placing the order" : o.status === "PLACED" ? "Placed the order" : "Asked for a second confirmation";
    case "track_order": return "Checked the order status";
    case "cancel_order": return o ? "Cancelled the order" : "Cancelling the order";
    case "get_past_orders": return "Looked at past orders";
    default: return name;
  }
}

export function ToolTrace({ parts, busy, meta }: { parts: DynamicToolUIPart[]; busy: boolean; meta?: GenieMeta }) {
  return (
    <div>
    <ul className="space-y-1 border-l-2 border-line pl-3">
      {parts.map((p) => {
        const out = p.state === "output-available" ? (p.output as Out) : undefined;
        const failed = !!out?.error || p.state === "output-error";
        const running = busy && !out && !failed;
        return (
          <li key={p.toolCallId}>
            <details className="text-sm text-muted">
              <summary className="list-none [&::-webkit-details-marker]:hidden">
                <span aria-hidden className={`mr-2 inline-block size-2 rounded-full ${failed ? "bg-chilli" : running ? "pulse-dot bg-marigold" : "bg-leaf"}`} />
                <span className={failed ? "text-chilli" : ""}>{describe(p.toolName, (p.input ?? {}) as Record<string, unknown>, out)}</span>
              </summary>
              <pre className="mt-1 max-h-56 overflow-auto rounded-lg border border-line bg-card p-2 text-xs">{`${p.toolName}(${JSON.stringify(p.input ?? {})})\n\n${JSON.stringify(out ?? null, null, 2)}`}</pre>
            </details>
          </li>
        );
      })}
    </ul>
    {meta && !busy && <p className="mt-1.5 pl-3 text-xs text-muted">{(meta.ms / 1000).toFixed(1)} s, {meta.engine === "code" ? "your yes went straight through, no AI needed" : meta.engine === "rules" ? "basic mode, without an AI model" : meta.model}. Open a step to see the MCP call.</p>}
    </div>
  );
}
