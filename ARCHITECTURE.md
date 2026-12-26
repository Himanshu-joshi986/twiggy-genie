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
  B[Backup rules engine]
  P[(Postgres)]
  C --> M --> T
  W --> G -->|in-memory MCP client| T
  W --> R --> D
  F --> R
  G --> L
  G -. all models down .-> B --> G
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

**What MCP cannot prove.** An outside assistant could call `preview_order` and `place_order` back to back; the server never sees what the person typed. Twiggy's own chat does see it, so Genie adds a stronger gate (`src/agent/tools.ts`): `place_order` is refused unless the latest message is a plain yes, and the preview is older than that message. "Yes, but make it two" is not a yes.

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
| A backup rules engine | Free model quotas run out and the link must work until 31 January | About 120 lines that understand less than a model; replies are labelled |

## Next

OAuth 2.1 for one-click connectors, MCP elicitation so that clients which support it ask the person directly, and a daily spending cap across orders.
