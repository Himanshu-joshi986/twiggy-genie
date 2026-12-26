import { ALLERGEN_WORDS, normalizeAllergens, stricterDiet } from "../domain/constraints";
import type { Diet } from "../domain/types";

/**
 * The parts of understanding that must not depend on a model's mood: limits the user stated, whether they
 * really said yes, and whether there is enough to act on. Plain rules, unit-tested, shared by both engines.
 */

/* ---------- limits ---------- */

const WORDS = [...ALLERGEN_WORDS].sort((a, b) => b.length - a.length).map((w) => `${w.replace(" ", "[ -]")}s?`).join("|");
const LIST = `(?:${WORDS})(?:\\s*(?:,|and|or|&|aur|\\/)\\s*(?:any\\s+|no\\s+)?(?:${WORDS}))*`;
const AVOID = [
  new RegExp(`\\b(?:no|without|avoid|avoiding|skip|minus|bina|not?\\s+any|can(?:'|no)?t\\s+(?:eat|have)|don'?t\\s+(?:eat|want|add))\\s+(?:any\\s+)?(${LIST})\\b`, "gi"),
  new RegExp(`\\ballerg(?:ic|y|ies)\\s*(?:to|:|is|are|hai)?\\s*(?:to\\s+)?(${LIST})\\b`, "gi"),
  new RegExp(`\\b(${LIST})\\s*(?:se\\s+)?(?:allerg(?:y|ic|ies)|intoleran(?:t|ce))`, "gi"),
  new RegExp(`\\b(${WORDS})[ -]free\\b`, "gi"),
  new RegExp(`\\b(${WORDS})\\s+(?:nahi|nahin|mat)\\b`, "gi"),
];

export interface Stated { avoid: string[]; diet: Diet | null; max_total: number | null; max_eta: number | null; min_spice: number | null; max_spice: number | null; quantity: number | null }

const NUMBER_WORDS: Record<string, number> = { one: 1, ek: 1, two: 2, do: 2, couple: 2, three: 3, teen: 3, four: 4, char: 4, five: 5, paanch: 5, six: 6, eight: 8, ten: 10, dus: 10, dozen: 12 };

export function readStated(text: string): Stated {
  const t = text.toLowerCase().replace(/[’`]/g, "'").replace(/(\d),(\d{3})/g, "$1$2");
  const avoid = AVOID.flatMap((re) => [...t.matchAll(re)].flatMap((m) => m[1].split(/\s*(?:,|\band\b|\bor\b|&|\baur\b|\/)\s*/).map((x) => x.replace(/^(?:any|no)\s+/, ""))));
  const isNegated = /\bnot?\s+(?:a\s+)?(?:veg|vegetarian|jain)\b/.test(t);
  let diet: Diet | null = null;
  if (!isNegated) {
    if (/\bjain\b/.test(t)) diet = "jain";
    else if (/(?<!non[- ]?)\b(?:pure veg|veg only|only veg|vegetarian|shakahari|vegan)\b/.test(t)) diet = "veg";
    else if (/\beggetarian\b/.test(t)) diet = "eggetarian";
  }
  if (/\bvegan\b/.test(t) && !/\bnot?\s+vegan\b/.test(t)) avoid.push("dairy", "egg");

  const NOT_MONEY = "(?!\\s*(?:min|minute|km|people|plates?|persons?|log)|\\d)";
  const money =
    t.match(new RegExp(`(?:under|below|less than|within|max(?:imum)?(?: of)?|up ?to|budget(?: is| of)?|not more than|limit(?: is| of)?)\\s*(?:₹|rs\\.?|inr|rupees)?\\s*(\\d{2,6})${NOT_MONEY}`)) ??
    t.match(/(?:₹|rs\.?\s*)?(\d{2,6})\s*(?:₹|rs\.?|rupees|rupaye)?\s*(?:se kam|ke andar|ke under|tak|max|or less)/);
  const perHead = /\b(?:each|per (?:person|head|plate|dish)|apiece)\b/.test(t);
  const eta = t.match(/(\d{1,3})\s*(?:-\s*)?(?:min|mins|minutes?|minat)\b/);
  const mild = /\b(?:not (?:too )?spicy|non[- ]spicy|less spicy|mild(?:er)?|no spice|kam teekha|kam spicy)\b/.test(t);
  const spicy = !mild && /\b(?:spicy|teekha|tikha|spicier|fiery)\b/.test(t);
  const q =
    t.match(/\b(\d{1,2})\s*(?:x|plates?|portions?|pcs|pieces?|servings?)?\s+(?!min|km|₹|rs|rupee|se kam|tak)[a-z]/)?.[1] ??
    t.match(/\b(?:make (?:it|that)|for|quantity|x)\s+(\d{1,2})\b(?!\s*(?:min|rs|rupee))/)?.[1] ??
    t.match(/\bx(\d{1,2})\b/)?.[1];
  const w = t.match(new RegExp(`\\b(?:make (?:it|that)|order|get|for|want|a|bhejo|chahiye)\\s+(${Object.keys(NUMBER_WORDS).join("|")})\\b`))?.[1] ?? t.match(/\b(ek|do|teen|char|paanch|two|three|four|five)\s+(?:plates?\s+)?[a-z]/)?.[1];
  return {
    avoid: normalizeAllergens(avoid).known,
    diet,
    max_total: money && !perHead ? Number(money[1]) : null,
    max_eta: eta ? Number(eta[1]) : null,
    min_spice: spicy ? 3 : null,
    max_spice: mild ? 1 : null,
    quantity: q ? Number(q) : w ? NUMBER_WORDS[w] : null,
  };
}

/** Safety limits accumulate over the conversation. A spending limit belongs to the latest message that names one. */
export function readConversation(userTexts: string[]) {
  const all = userTexts.map(readStated);
  return {
    avoid: [...new Set(all.flatMap((s) => s.avoid))],
    diet: all.reduce<Diet | null>((d, s) => (s.diet ? (d ? stricterDiet(d, s.diet) : s.diet) : d), null),
    max_total: all.at(-1)?.max_total ?? null,
  };
}

/* ---------- consent ---------- */

const YES = /^(?:(?:ok(?:ay)?|sure|great|perfect|cool|please|pls|yes|yeah|yep|yup|ya|haan?|ha+n|ji|theek hai|thik hai|alright)[\s,.!]*)*(?:yes|yeah|yep|yup|ya|y|ok(?:ay)?|sure|confirm(?:ed)?|haan?|ha+n|ji|theek hai|thik hai|done|perfect|go ahead|do it|proceed|(?:place|order|confirm|book)(?: (?:it|the order|this|this order|my order|order))?|(?:order )?kar ?do|mangwa ?do|👍|✅)(?:[\s,.!]*(?:please|pls|now|thanks|thank you|bhai|ji|go ahead|place it|place the order|order it|confirm|confirm it|kar ?do|order kar ?do|do it))*[\s.!👍✅]*$/iu;

/**
 * True only for a message that is nothing but agreement. "Yes but make it two" is an edit, and "ok, what
 * about dessert?" is a question; neither one is consent to spend money.
 */
export const isExplicitYes = (text: string) => text.trim().length <= 60 && YES.test(text.trim());

/* ---------- ask or act ---------- */

export interface TurnContext { cartItems: number; hasPastTurn: boolean; justAsked: boolean; vocabulary: Set<string> }
export type Decision = { mode: "act" } | { mode: "chat"; reply: string } | { mode: "ask"; why: string; question: string };

const REFERS_BACK = /^(?:please\s+)?(?:make (?:it|that)|same (?:again|thing|one)|add (?:one|two|another)(?: more)?$|(?:one|two|ek|do) more|another one|double it|ek aur|do kar ?do|swap|remove it|change it)/i;
const ORDERISH = /\b(?:some|any)thing\b|\bfood\b|\bhungry\b|\bbhookh?\b|\bkuch\b|\bkhana\b|\border\b|\beat\b|\bsurprise\b|\blunch\b|\bdinner\b|\bbreakfast\b|\bsnacks?\b|\bmeal\b/i;
const NOT_A_REQUEST = /\b(?:track|where|status|cancel|usual|last time|last order|reorder|previous|history|help|who|how|what can|kahan)\b/i;

/** Small talk, matched against the whole message, so "hi, one masala dosa" is still an order. */
const FILLER = "(?:[\\s,.!?]*(?:genie|twiggy|there|bro|bhai|yaar|dude|man|buddy|friend|ji|today|again|so much|a lot))*";
const HELLO = "h+i+|he+y+|hello+|helo|hola|yo+|sup|namaste|namaskar|good (?:morning|afternoon|evening)|hey there";
const HOW = "(?:what(?:'?s| is)|wh?at?s|wass?)\\s*(?:up+|going on|happening|new)|wh?[au]+s+up+|how (?:are|r) (?:you|u)(?: doing)?|how(?:'?s| is) it going|how do you do|kaise? ho|kya ha+l(?: hai| chal)?|kya chal raha(?: hai)?";
const talk = (s: string) => new RegExp(`^(?:(?:${HELLO})${FILLER}[\\s,.!?]*)*(?:${s})${FILLER}[\\s,.!?🙂😊👋🙏]*$`, "iu");
const SMALL_TALK: [RegExp, string][] = [
  [talk(HOW), "All good here, and the kitchens are busy! What are you in the mood for?"],
  [talk(HELLO), "Hi! What do you feel like eating? You can say something like \"something spicy under ₹300\"."],
  [talk("(?:who|what) (?:are|r) (?:you|u)|what(?: all)? can (?:you|u) do|how does (?:this|it) work|help(?: me)?"), "I'm Genie. Tell me a dish, a mood, a price or a time limit, and I'll find something that is safe for your diet and allergies. I can also reorder your usual or track an order. Nothing is ordered until you say yes."],
  [talk("thanks?|thank (?:you|u)|thx|ty|shukriya|dhanyavaa?d"), "Happy to help! Tell me whenever you're hungry."],
  [talk("bye+|good ?night|see (?:you|ya)|gn|tata"), "Bye! Come back when you're hungry."],
  [talk("lol+|ha(?:ha)+|he(?:he)+|nice|test(?:ing)?|hmm+"), "I'm here! Tell me a dish or a craving and I'll find it."],
];

/** Says yes to picking anything at all, as opposed to a message that simply has no food in it. */
export const wantsAnything = (text: string) => ORDERISH.test(text) || /\b(?:whatever|you (?:choose|pick|decide)|your choice|suggest|recommend|koi bhi|best|popular)\b/i.test(text);

/**
 * Ask when acting would mean guessing: the message points at something that is not there, or it asks for food
 * without one searchable detail. Otherwise act, because a preview is cheap to correct. Never ask twice in a row.
 */
export function decide(text: string, ctx: TurnContext): Decision {
  const t = text.trim();
  // First, so that a greeting can never reach the cart, not even as the answer to a question.
  const chat = SMALL_TALK.find(([re]) => re.test(t));
  if (chat) return { mode: "chat", reply: chat[1] };
  if (ctx.justAsked) return { mode: "act" };
  if (REFERS_BACK.test(t) && ctx.cartItems === 0 && !ctx.hasPastTurn)
    return { mode: "ask", why: "refers to an item, but the cart is empty and there is no earlier message", question: "Your cart is empty right now. Which dish would you like, and how many?" };
  if (NOT_A_REQUEST.test(t) || ctx.cartItems > 0) return { mode: "act" };
  const s = readStated(t);
  const specific =
    s.max_total !== null || s.max_eta !== null || s.min_spice !== null || s.max_spice !== null || s.diet !== null || s.avoid.length > 0 ||
    t.toLowerCase().split(/[^a-z0-9]+/).some((w) => ctx.vocabulary.has(w) || ctx.vocabulary.has(w.replace(/s$/, "")));
  if (!specific && ORDERISH.test(t))
    return { mode: "ask", why: "no cuisine, dish, restaurant, price, time or spice level given", question: "Happy to help! Are you in the mood for something spicy, something mild, or a dessert?" };
  return { mode: "act" };
}

/* ---------- is a model needed at all? ---------- */

const NUM = "\\d{1,2}|" + Object.keys(NUMBER_WORDS).join("|");
const COMMAND = new RegExp(`^(?:(?:no|ok|okay|please|actually)[\\s,]+)*(?:make (?:it|that) (?:${NUM})|(?:${NUM}) kar ?do|ek aur|one more|another one|(?:remove it|isko hata ?do)|\\d{1,2}|show me (?:the order preview|my cart)|(?:what(?:'?s| is) )?(?:in )?my cart|what(?:'?s| is) the total|(?:clear|empty) (?:the |my )?cart|(?:order )?my usual|(?:repeat|reorder|order) (?:my |the )?(?:last|previous) order|reorder|(?:something |anything )?cheaper|(?:where(?:'?s| is)|track) my order|cancel (?:my|the) order|no|nope|nahi|not (?:yet|now))(?: please| bhai)?[\\s.!?]*$`, "i");
/** "Okay, 2 of your first suggestion please, up to 500 is fine". */
export const PICKS_ONE = /^(?:(?:ok|okay|yes|sure)[\s,]+)*(?:\d{1,2} (?:of )?)?(?:the |your )?(?:first|second|third)(?: one| suggestion)?(?: please)?[\s,.!]*(?:is (?:fine|ok|okay))?[\s.!]*$/i;
const PLAIN = new Set(("wait a an the one some i im i'm am want need would like get give me us order bring send please pls for of my now today tonight ok okay then hi hey hello " +
  "late night late-night evening morning snack arrives food dish meal lunch dinner breakfast something anything add from plate plates that is mujhe kuch khana chahiye chaiye hai bhai yaar ek mein " + Object.keys(NUMBER_WORDS).join(" ")).split(" "));
const LIMITS = [
  /(?:that\s+(?:arrives?|comes?|reaches)\s+|delivered\s+|arriving\s+)?(?:in|within|under)?\s*\d{1,3}\s*-?\s*(?:minutes?|mins?|minat)\b/gi,
  /(?:under|below|less than|within|max|up ?to|budget)\s*(?:₹|rs\.?|inr)?\s*\d{2,6}(?:\s*(?:rs|rupees))?/gi,
  /(?:₹|rs\.?)?\s*\d{2,6}\s*(?:₹|rs|rupees|rupaye)?\s*(?:se kam|ke andar|ke under|tak)\b/gi,
  /\b(?:not (?:too )?spicy|spicy|teekha|tikha|mild)\b/gi, /\b(?:pure veg|vegetarian|jain|eggetarian)\b/gi,
];

/** "Up to 600 is fine": a new limit and nothing else. */
export const onlyRaisesLimit = (text: string) =>
  readStated(text).max_total !== null && LIMITS.reduce((s, re) => s.replace(re, " "), text.toLowerCase()).split(/[^a-z]+/).filter(Boolean).every((w) => /^(?:ok|okay|yes|is|its|fine|good|thats|make|raise|increase|change|set|my|the|limit|budget|to|it|please|now|new|chalega)$/.test(w));

/**
 * True when code understands every single word, so a model could add nothing but cost and delay. One word it does
 * not know ("without onion", "for my date") and the message goes to the model.
 */
const REFUSES = /^(?:i\s+)?(?:do(?:n'?t| not) (?:want|like)|(?:any|every)thing (?:but|except)|except|other than)\s+(?:a |an |any |the )?(.+?)[\s.!]*$/;
export function understoodFully(text: string, vocabulary: Set<string>): boolean {
  const t = text.trim().toLowerCase().replace(/[’`]/g, "'").replace(/(\d),(\d{3})/g, "$1$2");
  if (COMMAND.test(t) || onlyRaisesLimit(t)) return true;
  if (/\btomorrow\b/.test(t) || /^(?:add|order|get|send)\s+\d{3,}\s+[a-z ]+$/.test(t)) return true; // both get a fixed answer
  const refused = t.match(REFUSES)?.[1];
  if (refused) return refused.split(/\s+/).every((w) => vocabulary.has(w) || vocabulary.has(w.replace(/s$/, "")));
  if (t.includes("?")) return false;
  const swap = t.match(/^(?:please\s+)?(?:swap|replace|change)\s+(.+?)\s+(?:for|with|to)\s+(.+?)[\s.!]*$/);
  if (swap) return `${swap[1]} ${swap[2]}`.split(/\s+/).every((w) => vocabulary.has(w) || /^(?:the|my|it|that|a|an|one|something|else|less|more|spicy|spicier|milder|mild)$/.test(w));
  if (PICKS_ONE.test(LIMITS.reduce((s, re) => s.replace(re, " "), t).replace(/\s+/g, " ").trim())) return true;
  const superlative = /\b(?:cheapest|fastest|quickest|(?:best|top|highest)[ -]rated)\b/g;
  const rest = [...AVOID, ...LIMITS, superlative].reduce((s, re) => s.replace(re, " "), t).split(/[^a-z0-9'₹]+/).filter(Boolean);
  const isFood = (w: string) => vocabulary.has(w) || vocabulary.has(w.replace(/s$/, ""));
  const s = readStated(t);
  const isRequest = t.search(superlative) >= 0 || rest.some(isFood) || s.max_total !== null || s.max_eta !== null || s.min_spice !== null || s.max_spice !== null || s.diet !== null || s.avoid.length > 0;
  return isRequest && rest.every((w) => isFood(w) || PLAIN.has(w) || /^\d{1,2}$/.test(w));
}

/**
 * Models like to add filters nobody asked for ("South Indian", "under 200"), and then report that nothing was
 * found. A filter survives only if the user said something that could have meant it.
 */
export function onlyStated(tool: string, args: Record<string, unknown>, userTexts: string[]): Record<string, unknown> {
  const said = userTexts.join(" ").toLowerCase();
  const number = (n: unknown) => said.replace(/(\d),(\d{3})/g, "$1$2").includes(String(n));
  const reason: Record<string, boolean> = {
    max_price: userTexts.some((u) => readStated(u).max_total !== null) || /cheap|sasta|budget|less expensive|(?:₹|rs\.?)\s*\d/.test(said), max_total: number(args.max_total),
    max_eta_minutes: /min|hour|fast|quick|jaldi|soon|hurry/.test(said), min_rating: /rat(?:ed|ing)|best|top|star|good/.test(said),
    min_spice: /spic|teekh|tikh|hot|fiery/.test(said), max_spice: /spic|mild|teekh|tikh|light|kid|plain/.test(said),
    veg_only: /veg|jain|meat/.test(said), cuisine: !args.query, include_closed: /clos/.test(said),
  };
  const kept = Object.fromEntries(Object.entries(args).filter(([k]) => reason[k] ?? true));
  return tool === "search_restaurants" && kept.limit !== undefined ? { ...kept, limit: Math.max(5, Number(kept.limit) || 5) } : kept;
}

/** Words that make a request searchable: everything in dish, cuisine and restaurant names, plus a few synonyms. */
export function buildVocabulary(names: string[]) {
  const skip = new Set(["the", "special", "regular", "large", "combo", "house", "hub", "point", "corner", "co", "food", "express", "junction"]);
  const extra = ["dessert", "sweet", "mithai", "light", "healthy", "snack", "chaat", "breakfast", "dosa", "thali", "roll", "chicken", "mutton", "fish", "egg"];
  const words = names.flatMap((n) => n.toLowerCase().split(/[^a-z0-9]+/)).filter((w) => w.length > 2 && !/^\d+$/.test(w) && !skip.has(w));
  return new Set([...words, ...words.map((w) => w.replace(/s$/, "")), ...extra]);
}
