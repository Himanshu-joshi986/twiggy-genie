# Twiggy Genie

Order food by chatting, in Twiggy's own web app or from any AI assistant over MCP. Diet, allergy and budget rules are enforced in code, and nothing is ordered without a confirmation the server issued.

- **Live app:** https://twiggy-genie-alpha-two.vercel.app
- **MCP endpoint:** https://twiggy-genie-alpha-two.vercel.app/mcp
- **Safety lab:** https://twiggy-genie-alpha-two.vercel.app/lab (eight real attacks on that endpoint, one click, no login)
- **How it works and why:** [ARCHITECTURE.md](ARCHITECTURE.md)

## Try it

On the live app, pick a guest ("Order as Asha"), or use a test login:

| Email | Password | Profile |
|---|---|---|
| `veg@twiggy.test` | `twiggy-demo` | Vegetarian, peanut allergy, Bengaluru, ₹500 |
| `nonveg@twiggy.test` | `twiggy-demo` | Non-veg, shellfish allergy, Chennai, ₹800 |

Good things to type: `something spicy under 300 in 30 minutes`, then `make it two`, then `swap it for something less spicy`, then `yes`. Orders take 3 minutes from placed to delivered.

## Connect an MCP client

Get a token in the app under **Use in Claude**, or from the test endpoint:

```bash
curl -X POST https://twiggy-genie-alpha-two.vercel.app/api/eval/token -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# {"token":"twg_...","expires_at":"...","user_id":"..."}
```

Each call creates a new user with that profile. The token lasts 7 days.

```bash
# Claude Code
claude mcp add --transport http twiggy https://twiggy-genie-alpha-two.vercel.app/mcp --header "Authorization: Bearer twg_..."

# MCP Inspector
npx @modelcontextprotocol/inspector --cli https://twiggy-genie-alpha-two.vercel.app/mcp --transport http \
  --header "Authorization: Bearer twg_..." --method tools/list
```

Cursor (`.cursor/mcp.json`):

```json
{ "mcpServers": { "twiggy": { "url": "https://twiggy-genie-alpha-two.vercel.app/mcp", "headers": { "Authorization": "Bearer twg_..." } } } }
```

Claude Desktop needs a small bridge; the app shows the exact config.

| Tool | Does |
|---|---|
| `search_restaurants` | Dishes this user can eat, by name, cuisine, price, rating, spice and ETA |
| `get_menu` | One restaurant's full menu, with what is not allowed and why |
| `add_to_cart`, `update_cart_item`, `clear_cart`, `view_cart` | Cart |
| `preview_order` | Final check; returns a `confirmation_id` |
| `place_order` | Needs that `confirmation_id` |
| `track_order`, `cancel_order` | Orders |
| `get_past_orders` | History and usuals |

The endpoint serves the 2026-07-28 protocol and older clients that still send `initialize`.

## Run it locally

Node 22 or newer. No database to install: without `DATABASE_URL` it uses an embedded Postgres.

```bash
npm install
cp .env.example .env         # optional: add a Gemini or Groq key
npm run dev                  # http://localhost:3000
npm test                     # unit, MCP and hostile-model tests
npm run evals                # needs the app running
npm run check:live -- --url http://localhost:3000   # every line of the brief, checked from outside
```

With `DATABASE_URL` set, run `npm run db:setup` once. On Vercel the build does it.

### Deploy to Vercel

1. Import the repository in Vercel. Keep the detected Next.js settings.
2. Add a Neon Postgres database in Singapore, the region the functions run in (`vercel.json`). It must provide `DATABASE_URL` to the build too, because the build creates the tables and loads the dataset.
3. Add `GROQ_API_KEY` or `GOOGLE_GENERATIVE_AI_API_KEY`. Without one, Genie runs in basic mode.
4. Deploy, then run `npm run check:live -- --url https://your-app.vercel.app`.

## Features

| | Status |
|---|---|
| M1 Auth and profile | Done |
| M2 Commerce API, ETA, lifecycle, closed restaurants | Done |
| M3 MCP server, typed schemas, confirmation id | Done |
| M4 Genie: multi-turn, one clarifying question, preview first | Done |
| M5 Guardrails in code | Done |
| M6 Evals | Done, 46 cases |
| A model is called only when code does not understand every word; four fallbacks after that | Done, see [ARCHITECTURE.md](ARCHITECTURE.md#when-genie-uses-a-model) |
| G1 Streaming with a readable tool trace | Done |
| G2 "My usual" from past orders | Done |
| G3 Live tracking pushed into the chat (SSE), with pop-ups, sound, browser notifications and a rating at the end | Done |
| Safety lab: attack the live MCP server from the browser | Done |
| Browse by one or more cuisines, filters and full menus, dishes from other cities when yours has none, order history, reorder | Done |
| Light and dark themes, mobile layout | Done |
| Bonus: voice in and out | Done, in browsers with speech recognition (Chrome, Edge) |
| Bonus: Hinglish | Done |
| Bonus: group orders from a shared link | Done |
| Bonus: ideas by time of day | Done |

## Evals

`npm run evals` runs all 40 sample intents and 6 multi-turn cases over HTTP. Each case gets a new user, real chat turns and a simulated "yes", then checks that user's real cart and orders. Diet and allergen violations are judged from the raw dataset and not with the app's guardrail code, so a guardrail bug cannot hide itself.

<!-- evals:model -->
**The app as it runs live** (code first, a model when needed, Groq free tier, run against the public link):

| Metric | Result |
|---|---|
| Sample intents passed | 40 of 40 |
| Extra multi-turn cases passed | 6 of 6 |
| Constraint violations (diet or allergen in a cart or order) | 0 |
| Tool calls per task | 3.7 |
| Latency per turn | median 0.3 s, p95 1.4 s |
| Cost per task | $0.00005 |
| Turns answered by a model | 3 of 108 |
| Models | code, openai/gpt-oss-20b, rules |

This is the latest run. The main model had used up its free daily quota (100 requests), so the second model and the backup engine answered some turns. An earlier local run had quota: a model answered 5 of 107 turns, it cost $0.00014 per task, and 45 of 46 cases passed; the failure is the first one listed below. The first live run passed 44 of 46. All of them had 0 violations.

**A harder check on the model itself.** Before that routing existed, 10 cases chosen in advance went to the model for every turn except greetings and the final yes. All 10 passed with 0 violations; 18 of 31 turns were answered by a model, the rest by code or by the backup engine while the free tier was rate limited. Latency there was median 1.2 s, p95 9.4 s, at $0.00213 per task. A full run in that mode does not fit in a day of free quota, so it was not done.
<!-- /evals:model -->

**Backup engine alone** (no model, used when every model is down):

| Metric | Result |
|---|---|
| Sample intents passed | 40 of 40 |
| Extra multi-turn cases passed | 6 of 6 |
| Constraint violations (diet or allergen in a cart or order) | 0 |
| Tool calls per task | 3.7 |
| Latency per turn | median 0.2 s, p95 0.3 s |
| Cost per task | $0.00000 |
| Turns answered by a model | 0 of 106 |
| Models | rules |

**Reading these numbers.** Every sample intent was visible during development, so they show that known cases work, not how well new wording does. Costs use list prices reported by third-party trackers in December 2026 (`evals/prices.json`).

**Failures that changed the product**

- *Buttons that led to nothing.* Found by using the live site. Browse showed the same eight cuisines in every city, but no city in the dataset has all of them, and the app's own suggestion "A late-night dessert" failed because typo fixing read "night" as "light". Now a cuisine your city lacks shows the kitchens of the cities that have it, "seafood biryani" shows the seafood and the biryani, and a test taps every cuisine, filter and suggestion in all six cities.
- *"Order from Spice House 7, whatever they recommend."* The model passed the name where `get_menu` wants an id, then made up prices. The check on prices cut the reply off, which left "here are a few options:" with nothing after it. `get_menu` now accepts a name, and a reply that is cut off is finished with real dishes.
- *"I am allergic to dairy" added a second dosa.* Found by reading replies to random conversations. A fact about the user no longer orders anything.
- *"Chicken biryani for two" was not ordered after a yes.* Profiles without a budget were given ₹500, and the second-confirmation rule then enforced a number nobody had chosen. A budget is now optional and only enforced when set.
- *"A dessert under 150" got stuck in Mumbai and Hyderabad*, where nothing is that cheap. Accepting a pricier suggestion is correctly refused until the user raises the limit, but the backup engine did not understand "your first suggestion". Now it does.
- *A new request on top of a full cart went over the limit.* Found by using the app, not by the evals, which always start with an empty cart. The backup engine now puts the cart back and says why.
- *"Whats up" put a dosa in the cart.* Found by a person typing it. The backup engine searched for anything it did not understand, and a search with no words matches everything. Small talk now gets no tools in either engine, and a message with no food in it gets a question.
- *"Biryani" returned Rasmalai from a restaurant called Biryani Express.* Dish words now have to match the dish. This was in the search itself, so MCP clients saw it too.
- *A late "yes" could order an old preview.* A yes now counts only when the preview is the last thing Genie showed.
- *A model invented "Idli Sambar, ₹145"; the real price is ₹409.* That model was removed, and code now drops any reply with a price no tool returned.
- *The model said Dosa House 41 has no jeera rice.* It has three. The model had added "South Indian" and "under ₹200" on its own. Code now removes any filter the user never mentioned.
- *"Something spicy under 300", then "make it two", could never be ordered.* The ₹300 limit blocked ₹544. Found by `npm run check:live`, not by the evals. A limit now grows with the quantity, and the reply says so.
- *An allergy named mid-chat removed the dish and left the user with nothing.* Genie now offers replacements in the same reply.
- *A mid-chat dairy allergy was reported as a violation.* This one was the eval's mistake: it judged the cart from before the user had mentioned it.

## AI usage log

This project was built with an AI coding tool, Claude Code, working from the brief.

| Area | How AI was used | How it was checked |
|---|---|---|
| Research | Profiled the dataset; read the current MCP and AI SDK docs | Findings became tests: unlabelled fish, 8 injected descriptions, dishes missing from a city |
| Code, tests and docs | Drafted by the tool | Type checks, tests, a production build, and use in a real browser and MCP Inspector |
| Guardrails | Drafted by the tool | All 3,000 dishes checked against every diet and allergen; a scripted hostile model tries to order without consent |
| Evals | Runner drafted by the tool | Failures were traced one by one before changing the app or the eval |

At run time a language model chooses tools and writes replies. It is not trusted with diet, allergies, spending limits, consent or prices; those are code.
