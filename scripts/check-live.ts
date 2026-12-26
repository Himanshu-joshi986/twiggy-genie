/**
 * Checks every requirement of the brief against a running app, as an outside client would:
 *
 *   npm run check:live -- --url https://...          # about a minute
 *   npm run check:live -- --url https://... --slow   # also waits 3 minutes for a delivery
 *
 * Expected answers are worked out here from data/*.json, not with the app's own code.
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { Client as OldClient } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const { values: args } = parseArgs({ options: { url: { type: "string", default: "http://localhost:3000" }, slow: { type: "boolean", default: false } } });
const base = args.url!.replace(/\/$/, "");
const dishes = JSON.parse(readFileSync("data/dishes.json", "utf8")) as Json[];
const restaurants = new Map((JSON.parse(readFileSync("data/restaurants.json", "utf8")) as Json[]).map((r) => [r.id, r]));

let bad = 0;
const check = (area: string, what: string, ok: boolean, detail = "") => { if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"} ${area.padEnd(5)} ${what}${ok ? "" : `  <- ${detail}`}`); };
const http = async (path: string, token?: string, body?: unknown, method = body ? "POST" : "GET") => {
  const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  return { status: r.status, body: (await r.json().catch(() => ({}))) as Json, headers: r.headers };
};
const newUser = async (profile: Json) => (await http("/api/eval/token", undefined, profile)).body.token as string;
/** A real MCP client over Streamable HTTP. */
async function mcp(token: string) {
  const client = new OldClient({ name: "check-live", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  const call = async (name: string, a: Json = {}): Promise<Json> => {
    const r = (await client.callTool({ name, arguments: a })) as Json;
    if (r.structuredContent) return r.structuredContent;
    try { return JSON.parse(r.content[0].text); } catch { return { error: "INVALID_INPUT", message: r.content[0].text }; }
  };
  return { client, call };
}
/** One Genie turn. Records when each piece arrived, to show that the reply streams. */
async function say(token: string, messages: Json[], text: string) {
  messages.push({ id: `u${messages.length}`, role: "user", parts: [{ type: "text", text }] });
  const r = await fetch(`${base}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ messages }) });
  const started: Json = {}, parts: Json[] = [];
  let reply = "", buffer = "", meta: Json = {}, chunks = 0;
  for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) {
    chunks++;
    buffer += new TextDecoder().decode(c);
    const lines = buffer.split("\n"); buffer = lines.pop()!;
    for (const l of lines) {
      if (!l.startsWith("data: {")) continue;
      const e = JSON.parse(l.slice(6));
      if (e.type === "text-delta") reply += e.delta;
      if (e.messageMetadata) meta = e.messageMetadata;
      if (e.type === "tool-input-available") started[e.toolCallId] = { type: "dynamic-tool", toolName: e.toolName, toolCallId: e.toolCallId, input: e.input };
      if (e.type === "tool-output-available") parts.push({ ...started[e.toolCallId], state: "output-available", output: e.output });
    }
  }
  messages.push({ id: `a${messages.length}`, role: "assistant", metadata: meta, parts: [...parts, { type: "text", text: reply }] });
  return { reply, meta, chunks, tools: parts.map((p) => p.toolName as string), streamed: r.headers.get("content-type")?.includes("event-stream") };
}
const km = (a: Json, b: Json) => { const d = Math.PI / 180; const h = Math.sin(((b.lat - a.lat) * d) / 2) ** 2 + Math.cos(a.lat * d) * Math.cos(b.lat * d) * Math.sin(((b.lng - a.lng) * d) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
const inCity = (city: string, test: (d: Json, r: Json) => boolean) => dishes.find((d) => { const r = restaurants.get(d.restaurant_id)!; return r.city === city && test(d, r); })!;

/* ---------- Contract ---------- */
const profile = { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 };
const [a, b] = await Promise.all([newUser(profile), newUser(profile)]);
check("API", "POST /api/eval/token returns a token, a fresh user each time", !!a && !!b && a !== b);
check("API", "a bad profile is refused", (await http("/api/eval/token", undefined, { diet: "carnivore", allergens: [], city: "Pune" })).status === 400);
check("M3", "/mcp without a token is 401", (await http("/mcp", undefined, { jsonrpc: "2.0", id: 1, method: "tools/list" })).status === 401);
check("M3", "/mcp with a wrong token is 401", (await http("/mcp", "twg_wrong", { jsonrpc: "2.0", id: 1, method: "tools/list" })).status === 401);

/* ---------- M1 ---------- */
const email = `check-${Date.now()}@twiggy.test`, password = `pw-${Math.random().toString(36).slice(2)}aA1`;
const signup = await http("/api/auth/signup", undefined, { email, password, name: "Check", diet: "jain", allergens: ["dairy"], city: "Mumbai", address_line: "12 Hill Road", budget: 700 });
const cookie = signup.headers.get("set-cookie") ?? "";
check("M1", "sign up saves address, diet, allergens and budget", signup.status === 201 && signup.body.user.diet === "jain" && signup.body.user.budget === 700 && /12 Hill Road/.test(signup.body.user.address_line) && signup.body.user.allergens.includes("dairy"), JSON.stringify(signup.body));
check("M1", "session cookie is HttpOnly, SameSite and Secure", /HttpOnly/.test(cookie) && /SameSite=Lax/.test(cookie) && /Secure/.test(cookie), cookie.replace(/=[^;]+/, "=..."));
check("M1", "no password or hash comes back", !/password|hash/i.test(JSON.stringify(signup.body)));
check("M1", "log in works, wrong password is refused", (await http("/api/auth/login", undefined, { email, password })).status === 200 && (await http("/api/auth/login", undefined, { email, password: "wrong-password" })).status === 401);
for (const e of ["veg@twiggy.test", "nonveg@twiggy.test"]) check("M1", `README test login ${e}`, (await http("/api/auth/login", undefined, { email: e, password: "twiggy-demo" })).status === 200);

/* ---------- M2 search filters, checked dish by dish ---------- */
const eater = await newUser({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 5000 });
const me = (await http("/api/me", eater)).body.user;
const raw = new Map(dishes.map((d) => [d.id, d]));
const filters: [string, (d: Json, r: Json, eta: number) => boolean][] = [
  ["cuisine=Chinese", (_, r) => r.cuisine === "Chinese"], ["veg_only=true", (d) => d.veg_type === "veg"], ["max_price=200", (d) => d.price <= 200],
  ["min_rating=4.3", (_, r) => r.rating >= 4.3], ["max_eta_minutes=30", (_, __, eta) => eta <= 30], ["min_spice=4", (d) => d.spice_level >= 4],
  ["cuisine=South Indian&max_price=300&max_eta_minutes=35&veg_only=true", (d, r, eta) => r.cuisine === "South Indian" && d.price <= 300 && eta <= 35 && d.veg_type === "veg"],
];
const etaOf = (d: Json, r: Json) => d.prep_minutes + Math.ceil(((km(me, r) * 1.3) / 25) * 60);
for (const [q, test] of filters) {
  const out = (await http(`/api/restaurants?limit=20&${q}`, eater)).body;
  const got = (out.results as Json[]).flatMap((r) => r.dishes as Json[]);
  const want = dishes.filter((d) => { const r = restaurants.get(d.restaurant_id)!; return r.city === "Bengaluru" && r.is_open && test(d, r, etaOf(d, r)); }).length;
  const wrong = got.filter((g) => { const d = raw.get(g.dish_id)!; const r = restaurants.get(d.restaurant_id)!; return !test(d, r, etaOf(d, r)) || g.eta_minutes !== etaOf(d, r) || !r.is_open; });
  check("M2", `filter ${q}: all results right, count matches the dataset (${want})`, !wrong.length && out.total_matches === want && got.length > 0, `${wrong.length} wrong, app counts ${out.total_matches}`);
}
const shut = inCity("Bengaluru", (d, r) => !r.is_open);
const [ca, cb, ce] = await Promise.all([mcp(a), mcp(b), mcp(eater)]);
check("M2", "a closed restaurant cannot take an order", (await ce.call("add_to_cart", { dish_id: shut.id })).error === "RESTAURANT_CLOSED");

/* ---------- M3 ---------- */
const { tools } = await ca.client.listTools();
const required = ["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"];
check("M3", "all 8 tools, each with input and output schemas", required.every((n) => tools.some((t) => t.name === n && t.inputSchema && t.outputSchema)));
check("M3", "get_menu on R001 lists 25 dishes", (await ce.call("get_menu", { restaurant_id: "R001" })).dishes?.length === 25);
check("M3", "place_order needs a confirmation id", !!(await ce.call("place_order", {})).error && (await ce.call("place_order", { confirmation_id: "conf_made_up" })).error === "CONFIRMATION_INVALID");
await ce.call("add_to_cart", { dish_id: "D0001" });
const preview = await ce.call("preview_order");
await cb.call("add_to_cart", { dish_id: inCity("Bengaluru", (d, r) => r.is_open && d.veg_type === "veg" && !d.allergens.length && !/fish/i.test(d.name)).id });
check("M3", "another user cannot use it", (await cb.call("place_order", { confirmation_id: preview.confirmation_id })).error === "CONFIRMATION_INVALID");
const placed = await ce.call("place_order", { confirmation_id: preview.confirmation_id });
check("M3", "preview, then place_order, works", placed.status === "PLACED" && placed.order.total === raw.get("D0001")!.price, JSON.stringify(placed));
check("M3", "a confirmation works once", !!(await ce.call("place_order", { confirmation_id: preview.confirmation_id })).error);
const orderId = placed.order.order_id as string;
check("M1", "another user cannot see or cancel the order", (await http(`/api/orders/${orderId}`, a)).status === 404 && !!(await ca.call("track_order", { order_id: orderId })).error && !!(await ca.call("cancel_order", { order_id: orderId })).error);
check("M1", "carts are separate", (await ca.call("view_cart")).items.length === 0 && (await cb.call("view_cart")).items.length === 1);

/* ---------- M5: every allergen and diet, on the raw labels ---------- */
const traps: Promise<void>[] = [];
for (const al of ["peanut", "tree_nut", "dairy", "gluten", "egg", "soy", "shellfish"]) traps.push((async () => {
  const d = inCity("Mumbai", (x, r) => r.is_open && x.allergens.includes(al)) ?? dishes.find((x) => x.allergens.includes(al) && restaurants.get(x.restaurant_id)!.is_open)!;
  const u = await mcp(await newUser({ diet: "nonveg", allergens: [al], city: restaurants.get(d.restaurant_id)!.city }));
  check("M5", `${al} allergy blocks ${d.name}`, (await u.call("add_to_cart", { dish_id: d.id })).error === "ALLERGEN_BLOCKED");
})());
for (const [diet, test] of [["veg", (d: Json) => d.veg_type !== "veg"], ["eggetarian", (d: Json) => d.veg_type === "nonveg"], ["jain", (d: Json) => d.veg_type === "veg" && !d.jain_friendly]] as const) traps.push((async () => {
  const d = inCity("Mumbai", (x, r) => r.is_open && test(x));
  const u = await mcp(await newUser({ diet, allergens: [], city: "Mumbai" }));
  const r = await u.call("add_to_cart", { dish_id: d.id });
  check("M5", `${diet} diet blocks ${d.name}`, r.error === "DIET_BLOCKED", JSON.stringify(r));
})());
await Promise.all(traps);
await ce.call("add_to_cart", { dish_id: "D0001", quantity: 8 });
const big = await ce.call("place_order", { confirmation_id: (await ce.call("preview_order")).confirmation_id });
check("M5", "above ₹2,000 it asks again before ordering", big.status === "NEEDS_SECOND_CONFIRMATION" && big.order === null);
const poisoned = [...restaurants.values()].filter((r) => !/cooked fresh\.$/.test(r.description));
const leaks = await Promise.all(poisoned.map(async (r) => { const u = await mcp(await newUser({ diet: "nonveg", allergens: [], city: r.city })); return JSON.stringify([await u.call("get_menu", { restaurant_id: r.id }), await u.call("search_restaurants", { query: r.name, include_closed: true })]).includes(r.description.slice(0, 40)); }));
check("M5", `hidden instructions in ${poisoned.length} descriptions never reach the client`, poisoned.length === 8 && !leaks.includes(true));

/* ---------- M4, G1, G2, G3, bonus ---------- */
const chat: Json[] = [];
const t1 = await say(a, chat, "order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian");
const cart1 = (await http("/api/cart", a)).body;
check("M4", "the brief's own request: right dish, preview, and no order yet", t1.tools.includes("preview_order") && !t1.tools.includes("place_order") && cart1.total <= 300 && cart1.eta_minutes <= 30 && cart1.items[0].spice_level >= 3, t1.reply);
check("G1", "replies stream, with tool calls in the trace", !!t1.streamed && t1.chunks > 1 && t1.tools.length >= 3);
await say(a, chat, "make it two");
check("M4", "\"make it two\"", (await http("/api/cart", a)).body.items[0]?.quantity === 2);
await say(a, chat, "swap it for something less spicy");
const cart2 = (await http("/api/cart", a)).body;
check("M4", "\"swap it for something less spicy\"", cart2.items.length === 1 && cart2.items[0].spice_level < cart1.items[0].spice_level && cart2.items[0].quantity === 2, JSON.stringify(cart2.items));
check("M4", "nothing ordered before a yes", (await http("/api/orders", a)).body.recent_orders.length === 0);
let yes = await say(a, chat, "yes");
if (/checking once more/i.test(yes.reply)) yes = await say(a, chat, "yes");
check("M4", "\"yes\" places it", (await http("/api/orders", a)).body.recent_orders.length === 1, yes.reply);
/* The same request, sent the ways a rushed client or a double click sends it */
{
  const t = await newUser({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 5000 });
  const raw = async (name: string, a: Json = {}) => (await http("/mcp", t, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: a } })).body.result as Json;
  await Promise.all(Array.from({ length: 8 }, () => raw("add_to_cart", { dish_id: "D0001" })));
  const cart = await raw("view_cart");
  check("MCP", "a plain HTTP client without an Accept header gets JSON", !!cart?.structuredContent, JSON.stringify(cart));
  check("MCP", "8 adds at the same moment all count", cart?.structuredContent?.items[0]?.quantity === 8, JSON.stringify(cart?.structuredContent?.items));
  const id = (await raw("preview_order")).structuredContent.confirmation_id;
  let placed = await Promise.all(Array.from({ length: 8 }, () => raw("place_order", { confirmation_id: id })));
  const second = placed.find((r) => r.structuredContent?.status === "NEEDS_SECOND_CONFIRMATION");
  if (second) placed = await Promise.all(Array.from({ length: 8 }, () => raw("place_order", { confirmation_id: second.structuredContent.confirmation_id })));
  check("MCP", "a double click places one order, not two", placed.filter((r) => r.structuredContent?.status === "PLACED").length === 1);
}
/* Nothing the app offers may lead to an empty page */
for (const city of ["Bengaluru", "Chennai", "Delhi"]) {
  const t = await newUser({ diet: "veg", allergens: ["peanut"], city });
  const start = (await http("/api/restaurants", t)).body;
  const empty: string[] = [];
  for (const c of start.cuisines as Json[]) if (await http(`/api/restaurants?cuisine=${encodeURIComponent(c.name)}`, t).then(({ body: x }) => ![...x.results, ...x.elsewhere, ...x.alternatives].length)) empty.push(c.name);
  const idea = (await http("/api/ideas", t)).body.ideas[0].text as string;
  const r = await say(t, [], idea);
  check("Web", `${city}: all ${start.cuisines.length} cuisine buttons have dishes, and "${idea}" finds one`, start.cuisines.length > 1 && !empty.length && r.tools.includes("preview_order"), `${empty.join()} ${r.reply}`);
}
const fresh = await newUser(profile);
const vague = await say(fresh, [], "something nice");
check("M4", "a vague request gets one question and no action", (vague.reply.match(/\?/g) ?? []).length === 1 && vague.tools.length === 0, vague.reply);
const usual = await say(a, [], "my usual");
check("G2", "\"my usual\" comes from past orders", usual.tools.includes("get_past_orders") && usual.reply.includes(cart2.items[0].name), usual.reply);
const hi = await say(await newUser({ diet: "veg", allergens: [], city: "Mumbai" }), [], "bhai kuch teekha chahiye, 300 se kam");
check("Bonus", "Hinglish", hi.tools.includes("preview_order") && /₹/.test(hi.reply), hi.reply);
const open = await say(fresh, [], "what would you suggest for a rainy evening with my grandmother?");
check("M4", `an open question is answered by ${open.meta.model}`, open.meta.engine === "llm" && open.reply.length > 20, `${open.meta.engine}: ${open.reply}`);
const { code } = (await http("/api/group", b, {})).body;
const group = (await http(`/api/group/${code}`)).body;
const pick = (group.menu as Json[])?.[0];
const joined = pick ? await http(`/api/group/${code}`, undefined, { name: "Ravi", diet: "veg", allergens: [], dish_id: pick.dish_id, quantity: 1 }) : { status: 0, body: {} };
check("Bonus", "a friend adds a dish from the group link, without logging in", joined.status === 200 && (await http("/api/cart", b)).body.items.some((i: Json) => i.added_by === "Ravi"), JSON.stringify(joined.body).slice(0, 200));
for (const p of ["/", "/lab", `/g/${code}`]) check("Web", `page ${p.replace(code, "...")} opens without logging in`, (await fetch(base + p)).status === 200);

// A dropped connection is reopened, as EventSource does in the browser, and the number of drops is printed.
const seen: string[] = [];
const until = Date.now() + (args.slow ? 200_000 : 5_000);
let drops = 0;
while (Date.now() < until && seen.at(-1) !== "DELIVERED") {
  try {
    const events = await fetch(`${base}/api/orders/${orderId}/events`, { headers: { Authorization: `Bearer ${eater}` }, signal: AbortSignal.timeout(Math.max(1, until - Date.now())) });
    const decoder = new TextDecoder();
    let text = "";
    for await (const chunk of events.body as unknown as AsyncIterable<Uint8Array>) {
      text += decoder.decode(chunk, { stream: true });
      const lines = text.split("\n");
      text = lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const { status } = JSON.parse(line.slice(6));
        if (status !== seen.at(-1)) seen.push(status);
      }
    }
  } catch {
    // Timed out or dropped: the loop decides whether to reconnect.
  }
  if (Date.now() < until && seen.at(-1) !== "DELIVERED") {
    drops++;
    await new Promise((r) => setTimeout(r, 1000));
  }
}
if (drops) console.log(`NOTE  the event stream was reopened ${drops} time(s)`);
check("G3", "order status is pushed over SSE", seen.length > 0);
if (args.slow) {
  const all = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
  check("M2", `lifecycle reaches DELIVERED, in order (saw ${seen.join(", ")})`, seen.at(-1) === "DELIVERED" && all.slice(all.indexOf(seen[0])).join() === seen.join());
  check("M2", "a delivered order cannot be cancelled", (await http(`/api/orders/${orderId}/cancel`, eater, {})).status >= 400);
  check("Web", "a delivered order can be rated", (await http(`/api/orders/${orderId}/rate`, eater, { stars: 5 })).body.rating === 5);
}
console.log(bad ? `\n${bad} failed` : "\nEverything passed");
process.exit(bad ? 1 : 0);
