import { test } from "node:test";
import assert from "node:assert/strict";

import { normalizeEmail, MAX_EMAIL_LENGTH } from "../src/emails.js";
import { AppError } from "../src/errors.js";

test("normalizeEmail trims the address and puts it in lower case", () => {
  assert.equal(normalizeEmail("  Asha@Example.COM "), "asha@example.com");
});

test("normalizeEmail accepts ordinary shapes, including dots, plus signs and subdomains", () => {
  for (const email of ["a@b.co", "first.last@mail.example.org", "name+tag@example.com", "x_y-z@sub.domain.example.in"]) {
    assert.equal(normalizeEmail(email), email);
  }
});

test("normalizeEmail refuses things that are not shaped like an address", () => {
  const bad = ["", "   ", "plain", "no-at-sign.com", "@example.com", "asha@", "asha@example", "asha@.com x", "a b@example.com", "a@b@example.com", "asha@example.", "asha@ex ample.com"];
  for (const email of bad) {
    assert.throws(() => normalizeEmail(email), (error) => error instanceof AppError && error.code === "invalid_input", JSON.stringify(email));
  }
});

test("normalizeEmail refuses values that are not text", () => {
  for (const value of [undefined, null, 5, {}, [], ["a@b.co"]]) {
    assert.throws(() => normalizeEmail(value), /email must be a string/);
  }
});

test("normalizeEmail refuses control characters", () => {
  assert.throws(() => normalizeEmail("a\u0000@example.com"), /name@example\.com/);
  assert.throws(() => normalizeEmail("a@exa\u0007mple.com"), /name@example\.com/);
});

test("normalizeEmail has a length limit of 254 characters", () => {
  const longest = `${"a".repeat(MAX_EMAIL_LENGTH - "@e.co".length)}@e.co`;
  assert.equal(longest.length, MAX_EMAIL_LENGTH);
  assert.equal(normalizeEmail(longest), longest);
  assert.throws(() => normalizeEmail(`a${longest}`), /at most 254 characters/);
});
