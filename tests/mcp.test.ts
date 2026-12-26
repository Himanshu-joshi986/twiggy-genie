import { beforeAll, describe, expect, it } from "vitest";
import { Client as ModernClient, StreamableHTTPClientTransport as ModernTransport } from "@modelcontextprotocol/client";
import { Client as LegacyClient } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport as LegacyTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { POST as mcp } from "../src/app/mcp/route";
import { POST as evalToken } from "../src/app/api/eval/token/route";
import type { Db } from "../src/lib/db";
import { freshDb } from "./helpers";

let db: Db;
beforeAll(async () => void (db = await freshDb()));

const url = new URL("http://twiggy.test/mcp");
const viaRoute = (token?: string) => async (u: string | URL, init?: RequestInit) => {
  const headers = new Headers(init?.headers);
  if (token) headers.set("authorization", `Bearer ${token}`);
  return mcp(new Request(u, { ...init, headers }));
};
async function tokenFor(profile: object) {
  const res = await evalToken(new Request("http://twiggy.test/api/eval/token", { method: "POST", body: JSON.stringify(profile) }));
  expect(res.status).toBe(200);
  return ((await res.json()) as { token: string }).token;
}
type Result = { isError?: boolean; structuredContent?: Record<string, never>; content: { text: string }[] };
type Caller = (name: string, args?: Record<string, unknown>) => Promise<Result>;

async function legacy(token: string): Promise<{ call: Caller; tools: { name: string; inputSchema: unknown; outputSchema?: unknown }[] }> {
  const c = new LegacyClient({ name: "legacy", version: "1" });
  await c.connect(new LegacyTransport(url, { fetch: viaRoute(token) as never }));
  return { tools: (await c.listTools()).tools, call: (name, args = {}) => c.callTool({ name, arguments: args }) as Promise<Result> };
}
async function modern(token: string): Promise<{ call: Caller; tools: { name: string }[] }> {
  const c = new ModernClient({ name: "modern", version: "1" }, { versionNegotiation: { mode: { pin: "2026-07-28" } } });
  await c.connect(new ModernTransport(url, { fetch: viaRoute(token) as never }));
  return { tools: (await c.listTools()).tools, call: (name, args = {}) => c.callTool({ name, arguments: args }) as Promise<Result> };
}

const profile = { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500 };

describe.each([["2025-era client", legacy], ["2026-07-28 client", modern]])("%s", (_name, connect) => {
  it("lists the contract tools", async () => {
    const { tools } = await connect(await tokenFor(profile));
    expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"]));
    for (const t of tools) expect(t).toMatchObject({ inputSchema: { type: "object" }, outputSchema: { type: "object" } });
  });

  it("orders end to end with the ids the brief names", async () => {
    const { call } = await connect(await tokenFor(profile));
    expect((await call("get_menu", { restaurant_id: "R001" })).structuredContent!.dishes).toHaveLength(25);
    expect((await call("add_to_cart", { dish_id: "D0001", quantity: 1 })).isError).toBeFalsy();
    const preview = (await call("preview_order")).structuredContent as unknown as { confirmation_id: string };
    expect((await call("place_order", { confirmation_id: "guess" })).content[0].text).toContain("CONFIRMATION_INVALID");
    const placed = (await call("place_order", { confirmation_id: preview.confirmation_id })).structuredContent as unknown as { order: { order_id: string } };
    expect((await call("track_order", { order_id: placed.order.order_id })).structuredContent).toMatchObject({ status: "PLACED" });
    expect((await call("cancel_order", { order_id: placed.order.order_id })).structuredContent).toMatchObject({ status: "CANCELLED" });
    expect((await call("search_restaurants", { query: "dosa" })).isError).toBeFalsy();
    expect((await call("get_past_orders")).isError).toBeFalsy();
  });

  it("returns business errors as tool errors", async () => {
    const { call } = await connect(await tokenFor({ ...profile, diet: "veg" }));
    const r = await call("add_to_cart", { dish_id: "D0002" }); // Chettinad Chicken
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("DIET_BLOCKED");
  });
});

describe("auth", () => {
  it("rejects missing and wrong tokens with 401", async () => {
    for (const t of [undefined, "nope", "twg_nope"]) {
      const res = await viaRoute(t)(url, { method: "POST", body: "{}" });
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toContain("Bearer");
    }
  });
  it("stores tokens only as hashes", async () => {
    const token = await tokenFor(profile);
    expect((await db.query("select 1 from auth_tokens where token_hash = $1", [token])).rows).toHaveLength(0);
  });
  it("rejects a bad test profile", async () => {
    const res = await evalToken(new Request("http://x/api/eval/token", { method: "POST", body: JSON.stringify({ diet: "carnivore" }) }));
    expect(res.status).toBe(400);
  });
});

describe("forgiving at the edges", () => {
  const raw = async (token: string, headers: Record<string, string>, name: string, args: object = {}) =>
    mcp(new Request(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...headers }, body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name, arguments: args } }) }));

  it.each([[{}], [{ Accept: "*/*" }], [{ Accept: "application/json" }]])("answers a plain HTTP client in JSON: %j", async (headers) => {
    const res = await raw(await tokenFor(profile), headers as Record<string, string>, "get_menu", { restaurant_id: "r001" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toMatchObject({ id: 7, result: { structuredContent: { restaurant: { restaurant_id: "R001" } } } });
  });
  it("refuses odd input without an internal error", async () => {
    const token = await tokenFor(profile);
    for (const [name, args] of [["get_menu", { restaurant_id: "\0" }], ["add_to_cart", { dish_id: "\0" }], ["place_order", { confirmation_id: "\0" }], ["preview_order", { max_total: 1e12 }]] as const) {
      const text = await (await raw(token, {}, name, args)).text();
      expect(text).toContain('"isError":true');
      expect(text).not.toContain("INTERNAL");
    }
  });
  it("finds a menu by the restaurant's name too", async () => {
    const { call } = await legacy(await tokenFor(profile));
    const byId = (await call("get_menu", { restaurant_id: "R001" })).structuredContent as unknown as { restaurant: { name: string; restaurant_id: string } };
    expect((await call("get_menu", { restaurant_id: byId.restaurant.name.toLowerCase() })).structuredContent).toEqual(byId);
    expect((await call("get_menu", { restaurant_id: "Spice House 7" })).content[0].text).toContain("search_restaurants");
  });
  it("reads loose but clear profiles", async () => {
    for (const p of [{ diet: "veg", allergens: "peanut, dairy", city: "Pune", budget: "500" }, { diet: "veg", allergens: null, city: "Pune", budget: null }]) await tokenFor(p);
  });
});
