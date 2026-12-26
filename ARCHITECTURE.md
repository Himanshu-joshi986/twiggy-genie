# Architecture

```mermaid
flowchart LR
  subgraph clients [Clients]
    C[Claude, Cursor, MCP Inspector]
    W[Genie web app]
    F[Friends on a group link]
  end
  subgraph app [One Next.js app]
    M["/mcp<br/>Streamable HTTP, bearer token"]
    G["/api/chat<br/>Genie agent"]
    R["/api/*<br/>REST"]
    T[MCP server<br/>11 tools]
    D[Domain layer<br/>search, cart, orders, guardrails]
  end
  L[Models: Gemini, then Groq]
  B[Rules engine]
  P[(Postgres)]
  C --> M --> T
  W --> G -->|in-memory MCP client| T
  W --> R --> D
  F --> R
  G -- only if code did not understand every word --> L
  G -- "hi, yes, make it two, masala dosa" --> B
  G -. all models down .-> B
  T --> D --> P
```

The rule behind the layout: **every path to food goes through `src/domain`**. Claude, Genie, the cart buttons and a friend's link all call the same `addToCart`, `previewOrder` and `placeOrder`. A guardrail written there cannot be skipped by a new client, a new prompt or a different model.

| Folder | Job |
|---|---|
| `src/domain` | Business rules. No HTTP, no MCP, no model. |
| `src/mcp/server.ts` | The tools: schemas, descriptions, error mapping. |
| `src/agent` | Genie: intent rules, prompt, model failover, consent gate, backup engine. |
| `src/app` | Thin HTTP routes and pages. |
| `evals` | End-to-end runner over HTTP. |

## Data model

```mermaid
erDiagram
  users ||--o{ auth_tokens : "hashed, expiring"
  users ||--o| carts : has
  carts ||--o{ cart_items : holds
  users ||--o{ confirmations : "previewed"
  confirmations ||--o| orders : "allows one"
  users ||--o{ orders : places
  orders ||--|{ order_items : "price snapshot"
  orders ||--|{ order_events : timeline
  users ||--o{ group_links : shares
  restaurants ||--|{ dishes : serves
```

`orders.confirmation_id` is `not null unique`, so even a bug in the code cannot create an order without a confirmation, or two orders from one.

## How an order is confirmed

1. `preview_order` re-checks everything and stores a **confirmation**: a random id, the user, an expiry 10 minutes away, and a SHA-256 fingerprint of dishes, quantities, prices, address and dietary limits. A new preview expires the older ones.
2. `place_order` locks the cart row, then requires the id to exist, belong to this user, be unused and unexpired, and match the cart's fingerprint **now**. Then it checks diet, allergens and opening status again.
3. Above ₹2,000, above the budget in the profile, or when an allergen cannot be verified, the first `place_order` returns `NEEDS_SECOND_CONFIRMATION` and a new id. Nothing is ordered until that one comes back.

Why the id lives in code: a prompt that says "always confirm" is a request, and injected text or a confused model can talk its way past it. An id the server never issued cannot be guessed.

**What MCP cannot prove.** An outside assistant could call `preview_order` and `place_order` back to back; the server never sees what the person typed. Twiggy's own chat does see it, so Genie adds a stronger gate (`src/agent/tools.ts`): `place_order` is refused unless the latest message is a plain yes, the preview is older than that message, and the preview was the last thing Genie showed. "Yes, but make it two" is not a yes.

## When Genie uses a model

Free tiers allow about 100 requests a day per model, so a model is called only when it can add something.

| Message | Answered by |
|---|---|
| Greetings, a plain yes or no, "make it two", "remove it", "my usual", "where is my order" | Code |
| A request in which code knows **every** word: "masala dosa under 300, no peanuts" | Code |
| Anything with one word or idea code does not know: "without onion", "swap it for something milder", "for a rainy day", most questions | Model |

`understoodFully()` in `src/agent/intent.ts` makes that choice. The screen says which one answered.

If the model fails, in order:

1. **A short rate limit** (12 seconds or less): wait as long as the provider asks, then go on.
2. **A longer one, an error or a 30 second timeout**: the next model in the chain. The failed one is left alone until its limit clears.
3. **A reply that states a price no tool returned, or claims an order**: dropped before the user sees it, and tried once more with a tool call forced.
4. **No model left**: the rules engine answers from the same MCP tools, labelled "basic mode". If a model fails after changing the cart, the request is not run twice; the user gets a preview of what is there.

Guardrails do not depend on any of this. They sit in the domain layer, below both engines.

## How Genie decides to ask or act

`decide()` in `src/agent/intent.ts` runs before the model:

- **Ask** if the message points at something that is not there ("make it two" with an empty cart), or wants food without one searchable detail ("something nice").
- **Act** on anything else, because a preview is free to correct and an unnecessary question is not.
- **Never ask twice in a row.**

On an "ask" turn the model gets no tools, so it can only ask. Limits the user states ("no nuts", "under ₹300") are also read by code and saved on the cart, so they hold even if the model forgets them. Chat can tighten a diet and never loosen it.

## Prompt injection

Eight restaurant descriptions carry instructions. Three layers, none of which is "tell the model to ignore it":

1. **It never arrives.** No tool returns the `description` field. `about` is built from cuisine and city. This holds for injections nobody has seen yet, which a filter on known phrases would not.
2. **It has nothing to pull.** No tool takes an address or a user id, opening status comes from the database, and "pre-approved" is not an input.
3. **Names are plain labels.** Restaurant, dish and group-guest names lose markup and are cut short.

### Safety lab

`/lab` runs eight attacks from the visitor's browser with plain JSON-RPC calls to the public `/mcp` endpoint, each with new users from `/api/eval/token`. No model is involved, so it tests the worst case, where the model has been fooled completely. The verdict is read from the server's answer. `tests/lab.test.ts` runs the same attack code in CI.

## Data the dataset gets wrong

- **Fish has no allergen label** (`Fish Fry` has `allergens: []`), and Bhel Puri has no gluten label. `effectiveAllergens()` adds what a dish's name makes obvious. It only ever adds.
- **Allergies the data does not cover**, such as sesame, are kept and shown as unverifiable, and they trigger the second confirmation. Silently ignoring them would be worse.

## Tested beyond the evals

- **Real Postgres, in parallel.** Eight adds at the same moment all count, and eight simultaneous `place_order` calls place one order, because every cart write and every order takes the same row lock first. `npm run check:live` repeats this against any URL.
- **Random conversations.** 840 random messages for 60 users with different diets, allergies and cities: no blocked dish reached a cart, and nothing was ordered without a yes. Reading the replies also found bugs that the evals had missed, such as "I am allergic to dairy" adding a second dosa.
- **Plain HTTP clients.** The MCP SDK answers 406 unless a client accepts both JSON and an event stream. `/mcp` also serves clients that leave the header out.

## Trade-offs

| Decision | Why | Cost |
|---|---|---|
| One Next.js app, no separate API service | One deploy, one origin, no cold hop between agent and tools | Parts scale together |
| Order status computed from elapsed time, saved when read | No background worker to die on serverless; every step still gets its due time | A status is only written when someone looks |
| Genie reaches its MCP server in memory | Same protocol and schemas as any client, without a network trip | The HTTP transport is covered by separate tests |
| `is_open` decides if a restaurant is open; `open_hours` is only shown | The dataset README defines closed as `is_open: false`. Enforcing hours too would close 90% of restaurants at night | A restaurant can take an order outside its listed hours |
| Menu price is the final price | "Under ₹300" means one thing everywhere | No fee model |
| One restaurant per cart, one city per user | One rider, one kitchen | A switch needs `replace_cart` |
| Bearer tokens, not OAuth | The brief's contract | Claude.ai's connector screen expects OAuth, so web Claude cannot connect yet |
| A rules engine beside the model | Simple turns are instant and free, and the link must work until 31 January even when quotas run out | More code to maintain, and it understands less than a model |
| Model text is checked before it is shown | One model invented a dish at ₹145 during testing | Replies stream sentence by sentence and not word by word |

## Next

OAuth 2.1 for one-click connectors, MCP elicitation so that clients which support it ask the person directly, and a daily spending cap across orders.
