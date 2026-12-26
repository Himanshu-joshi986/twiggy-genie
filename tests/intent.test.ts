import { describe, expect, it } from "vitest";
import { buildVocabulary, decide, isExplicitYes, onlyStated, readConversation, readStated, understoodFully } from "../src/agent/intent";

describe("readStated", () => {
  it.each([
    ["order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian", { avoid: ["peanut"], diet: "veg", max_total: 300, max_eta: 30, min_spice: 3 }],
    ["chinese food, I am allergic to soy", { avoid: ["soy"], max_total: null }],
    ["jain food, gluten free", { avoid: ["gluten"], diet: "jain" }],
    ["a vegetarian dinner without dairy under 350", { avoid: ["dairy"], diet: "veg", max_total: 350 }],
    ["I'm allergic to peanuts and prawns", { avoid: ["peanut", "shellfish"] }],
    ["order 10 paneer biryanis for the office", { quantity: 10, max_total: null, avoid: [] }],
    ["chicken biryani for two", { quantity: 2, diet: null }],
    ["make it two", { quantity: 2 }],
    ["something under 30 minutes", { max_total: null, max_eta: 30 }],
    ["mujhe kuch teekha chahiye 250 se kam", { min_spice: 3, max_total: 250 }],
    ["non veg thali under ₹1,500", { diet: null, max_total: 1500 }],
    ["egg fried rice please", { avoid: [], diet: null }],
    ["dinner for 4 under 200 each", { max_total: null, quantity: 4 }],
    ["moongfali se allergy hai", { avoid: ["peanut"] }],
    ["not too spicy please", { max_spice: 1, min_spice: null }],
  ])("%s", (text, want) => expect(readStated(text)).toMatchObject(want));

  it("keeps allergies for the whole chat but not an old price limit", () => {
    expect(readConversation(["no nuts, under 200", "something else"])).toEqual({ avoid: ["peanut", "tree_nut"], diet: null, max_total: null });
  });
});

describe("isExplicitYes", () => {
  it.each(["yes", "Yes!", "yes please", "haan", "haan ji, order kar do", "ok go ahead", "confirm", "place the order", "Yes, place it", "theek hai", "👍", "sure"])("yes: %s", (t) => expect(isExplicitYes(t)).toBe(true));
  it.each(["yes but make it two", "no", "ok what about dessert?", "yes, and add a lassi", "don't place the order", "not yet", "confirm if it has peanuts", "maybe", "", "do", "order pizza", "yes if under 200"])("not yes: %s", (t) => expect(isExplicitYes(t)).toBe(false));
});

describe("understoodFully", () => {
  const v = buildVocabulary(["Paneer Biryani", "Masala Dosa", "Chinese", "Gulab Jamun"]);
  it.each(["masala dosa please", "make it two", "no make it 1", "ek aur", "one paneer biryani", "order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian", "chinese food, I am allergic to soy", "bhai kuch teekha khana hai, 300 se kam mein", "a dessert under 150", "Show me the order preview", "where is my order?", "okay, your first suggestion please", "okay, 10 of your first suggestion please", "your first suggestion please, up to 500 is fine", "wait, I am allergic to dairy", "swap the paneer for something less spicy"])("code: %s", (t) => expect(understoodFully(t, v)).toBe(true));
  it.each(["masala dosa without onion", "masala dosa and paneer biryani", "something for my date", "is masala dosa spicy?", "swap the paneer for whatever my mother likes", "paneer biryani but not from yesterday's place", "make it two and add a gulab jamun", "i am sad", "order food"])("model: %s", (t) => expect(understoodFully(t, v)).toBe(false));
});

describe("onlyStated", () => {
  it("drops filters the user never mentioned and keeps the ones they did", () => {
    expect(onlyStated("search_restaurants", { query: "jeera rice", cuisine: "South Indian", max_price: 200, limit: 1 }, ["order a jeera rice from Dosa House 41"])).toEqual({ query: "jeera rice", limit: 5 });
    expect(onlyStated("search_restaurants", { query: "dosa", max_price: 200, min_spice: 3 }, ["a dosa for my cousin"])).toEqual({ query: "dosa" });
    expect(onlyStated("search_restaurants", { cuisine: "Chinese", max_price: 300, min_spice: 3 }, ["spicy chinese for my cousin under 300"])).toEqual({ cuisine: "Chinese", max_price: 300, min_spice: 3 });
    expect(onlyStated("preview_order", { max_total: 2000 }, ["one dosa"])).toEqual({});
  });
});

describe("decide", () => {
  const ctx = { cartItems: 0, hasPastTurn: false, justAsked: false, vocabulary: buildVocabulary(["Paneer Biryani", "Chinese", "Prawn Curry", "Spice House 7"]) };
  it.each(["something nice", "make it two", "I'm hungry", "order some food", "kuch khana hai", "swap the paneer for something less spicy"])("asks: %s", (t) => expect(decide(t, ctx).mode).toBe("ask"));
  it.each(["chinese food", "paneer biryani", "something spicy", "dinner under 350", "get me a light jain lunch", "track my order", "a dessert under 150", "my usual", "hi, one paneer biryani", "help me order dinner", "yo, something spicy", "ok", "the first one"])("acts: %s", (t) => expect(decide(t, ctx).mode).toBe("act"));
  it.each(["hi", "hii", "Hiii!", "heyy", "hello genie", "whats up", "what's up?", "whatsup", "wassup bro", "sup", "hey, how are you?", "kaise ho bhai", "kya haal hai", "thanks!", "thank you so much", "who are you?", "what can you do", "good morning", "bye", "lol"])("chats: %s", (t) => {
    expect(decide(t, ctx).mode).toBe("chat");
    expect(decide(t, { cartItems: 1, hasPastTurn: true, justAsked: true, vocabulary: ctx.vocabulary }).mode).toBe("chat");
  });
  it("never asks twice in a row, and edits a cart that exists", () => {
    expect(decide("anything", { ...ctx, justAsked: true }).mode).toBe("act");
    expect(decide("make it two", { ...ctx, cartItems: 1, hasPastTurn: true }).mode).toBe("act");
  });
});
