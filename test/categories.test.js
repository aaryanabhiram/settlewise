// The fixed list of categories and the keyword rules that guess one without a model.

import { test } from "node:test";
import assert from "node:assert/strict";

import { CATEGORIES, DEFAULT_CATEGORY, normalizeCategory } from "../src/categories.js";
import { categoryByKeywords } from "../src/ai/keywordCategory.js";

// ---------- the list ----------

test("the categories are a fixed list of seven, and the default is one of them", () => {
  assert.deepEqual(CATEGORIES, ["Food", "Travel", "Stay", "Shopping", "Entertainment", "Bills", "Other"]);
  assert.equal(DEFAULT_CATEGORY, "Other");
  assert.ok(CATEGORIES.includes(DEFAULT_CATEGORY));
});

test("normalizeCategory gives the category a text names, ignoring capitals and surrounding spaces", () => {
  for (const category of CATEGORIES) {
    assert.equal(normalizeCategory(category), category);
    assert.equal(normalizeCategory(category.toUpperCase()), category);
    assert.equal(normalizeCategory(`  ${category.toLowerCase()} `), category);
  }
});

test("normalizeCategory gives null for anything that is not one of the categories", () => {
  for (const notACategory of ["", "  ", "Foods", "Fo od", "Groceries", "Other!", null, undefined, 5, true, {}, [], ["Food"]]) {
    assert.equal(normalizeCategory(notACategory), null, String(notACategory));
  }
});

// ---------- the keyword rules ----------

test("categoryByKeywords knows the everyday words of each category", () => {
  const cases = [
    ["Dinner at Zomato", "Food"],
    ["morning chai", "Food"],
    ["Uber to the airport", "Travel"],
    ["petrol", "Travel"],
    ["Hotel booking", "Stay"],
    ["airbnb", "Stay"],
    ["Amazon order", "Shopping"],
    ["gift for Dev", "Shopping"],
    ["Netflix", "Entertainment"],
    ["movie tickets", "Entertainment"],
    ["Electricity bill", "Bills"],
    ["wifi recharge", "Bills"],
  ];
  for (const [text, expected] of cases) {
    assert.equal(categoryByKeywords(text), expected, text);
  }
});

test("categoryByKeywords ignores capitals and punctuation", () => {
  assert.equal(categoryByKeywords("DINNER!!!"), "Food");
  assert.equal(categoryByKeywords("...uber..."), "Travel");
  assert.equal(categoryByKeywords("dinner, drinks & dessert"), "Food");
});

test("the first word of the text that is on a list decides", () => {
  assert.equal(categoryByKeywords("Uber to the hotel"), "Travel");
  assert.equal(categoryByKeywords("hotel uber"), "Stay");
  assert.equal(categoryByKeywords("something random then dinner then uber"), "Food");
});

test("only whole words count: a word that merely contains a listed word does not", () => {
  assert.equal(categoryByKeywords("autograph"), "Other"); // contains "auto"
  assert.equal(categoryByKeywords("restaurants"), "Other"); // plural of a listed word is not listed
  assert.equal(categoryByKeywords("brother"), "Other");
});

test("with no listed word the answer is Other, for any kind of text", () => {
  for (const text of ["", "   ", "misc", "123", "!!!", "चाय", "🍕", "a".repeat(5000)]) {
    assert.equal(categoryByKeywords(text), "Other", text.slice(0, 20));
  }
});

test("categoryByKeywords always answers with one of the categories, even for odd input", () => {
  for (const text of [undefined, null, 42, {}, ["dinner"]]) {
    assert.ok(CATEGORIES.includes(categoryByKeywords(text)), String(text));
  }
});
