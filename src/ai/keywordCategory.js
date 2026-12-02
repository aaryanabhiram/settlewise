// Guessing a category from the words of a description, with no model involved. This is what
// answers when the AI model is not set up or not reachable, so it must be dependable rather than
// clever: a fixed list of words per category, the first word in the text that is on a list wins.

import { CATEGORIES, DEFAULT_CATEGORY } from "../categories.js";

const WORDS_BY_CATEGORY = {
  Food: [
    "dinner", "lunch", "breakfast", "brunch", "snack", "snacks", "food", "meal", "pizza", "burger", "biryani",
    "dosa", "thali", "chai", "tea", "coffee", "cafe", "restaurant", "dhaba", "zomato", "swiggy", "groceries",
    "grocery", "drinks", "beer", "juice", "icecream", "dessert", "bakery",
  ],
  Travel: [
    "uber", "ola", "rapido", "cab", "taxi", "auto", "rickshaw", "bus", "train", "flight", "flights", "metro",
    "petrol", "diesel", "fuel", "toll", "parking", "ticket", "tickets", "ride", "irctc", "bike", "ferry",
  ],
  Stay: ["hotel", "hostel", "airbnb", "resort", "rent", "room", "homestay", "lodge", "villa", "stay", "oyo"],
  Shopping: ["shopping", "shirt", "shoes", "clothes", "amazon", "flipkart", "gift", "gifts", "mall", "souvenir", "souvenirs", "bag"],
  Entertainment: ["movie", "movies", "cinema", "netflix", "concert", "show", "game", "games", "party", "bowling", "club", "museum", "trek", "safari"],
  Bills: ["electricity", "wifi", "internet", "recharge", "water", "gas", "bill", "bills", "subscription", "phone", "broadband", "maintenance"],
};

// word -> category, built once from the lists above
const CATEGORY_OF_WORD = new Map();
for (const category of CATEGORIES) {
  for (const word of WORDS_BY_CATEGORY[category] ?? []) {
    CATEGORY_OF_WORD.set(word, category);
  }
}

// The category for `text`, or "Other" when no word of it is on a list.
export function categoryByKeywords(text) {
  const words = String(text).toLowerCase().split(/[^\p{L}\p{N}]+/u);
  for (const word of words) {
    if (CATEGORY_OF_WORD.has(word)) {
      return CATEGORY_OF_WORD.get(word);
    }
  }
  return DEFAULT_CATEGORY;
}
