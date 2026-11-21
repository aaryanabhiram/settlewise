import { test } from "node:test";
import assert from "node:assert/strict";

import { normalizeName, normalizeDescription, nameKeyOf, MAX_NAME_LENGTH, MAX_DESCRIPTION_LENGTH } from "../src/names.js";
import { AppError, ErrorCode } from "../src/errors.js";
import { makeRandom } from "./prng.js";

function assertInvalid(action, messagePattern) {
  assert.throws(action, (error) => {
    assert.ok(error instanceof AppError, "should be an AppError");
    assert.equal(error.code, ErrorCode.INVALID_INPUT);
    assert.match(error.message, messagePattern);
    return true;
  });
}

test("AppError carries a code and a message and is an Error", () => {
  const error = new AppError(ErrorCode.CONFLICT, "clash");
  assert.ok(error instanceof Error);
  assert.equal(error.name, "AppError");
  assert.equal(error.code, "conflict");
  assert.equal(error.message, "clash");
});

test("the error codes are distinct strings", () => {
  const codes = Object.values(ErrorCode);
  assert.equal(new Set(codes).size, 6);
  assert.deepEqual(codes, ["invalid_input", "not_found", "conflict", "unauthenticated", "forbidden", "rate_limited"]);
});

test("normalizeName trims spaces and keeps inner spaces and capitals", () => {
  assert.equal(normalizeName("  Asha Rao  ", "name"), "Asha Rao");
  assert.equal(normalizeName("Weekend  trip", "name"), "Weekend  trip");
  assert.equal(normalizeName(" x ", "name"), "x"); // non-breaking spaces are trimmed too
});

test("normalizeName accepts names of 1 to 60 characters and non-ASCII letters", () => {
  assert.equal(normalizeName("a", "name"), "a");
  assert.equal(normalizeName("a".repeat(MAX_NAME_LENGTH), "name").length, MAX_NAME_LENGTH);
  assert.equal(normalizeName("आशा", "name"), "आशा");
});

test("normalizeName rejects non-strings", () => {
  for (const value of [undefined, null, 5, {}, [], true]) {
    assertInvalid(() => normalizeName(value, "member name"), /member name must be a string/);
  }
});

test("normalizeName rejects empty and whitespace-only names", () => {
  for (const value of ["", " ", "   ", "\t", "\n", "   "]) {
    assertInvalid(() => normalizeName(value, "group name"), /group name must not be empty/);
  }
});

test("normalizeName rejects names that are too long (checked after trimming)", () => {
  assertInvalid(() => normalizeName("a".repeat(MAX_NAME_LENGTH + 1), "name"), /at most 60 characters/);
  assert.equal(normalizeName("  " + "a".repeat(MAX_NAME_LENGTH) + "  ", "name").length, MAX_NAME_LENGTH);
});

test("normalizeName rejects control characters inside a name", () => {
  for (const value of ["a\nb", "a\tb", "a\u0000b", "a\u001bb", "a\u007fb"]) {
    assertInvalid(() => normalizeName(value, "name"), /control characters/);
  }
});

test("normalizeDescription follows the same rules with a longer limit of 100", () => {
  assert.equal(normalizeDescription("  Dinner at Lakeside  ", "description"), "Dinner at Lakeside");
  assert.equal(normalizeDescription("a".repeat(MAX_DESCRIPTION_LENGTH), "description").length, MAX_DESCRIPTION_LENGTH);
  assert.equal(normalizeDescription("a".repeat(MAX_NAME_LENGTH + 1), "description").length, MAX_NAME_LENGTH + 1);
  assertInvalid(() => normalizeDescription("a".repeat(MAX_DESCRIPTION_LENGTH + 1), "description"), /description must be at most 100 characters/);
  assertInvalid(() => normalizeDescription("   ", "description"), /description must not be empty/);
  assertInvalid(() => normalizeDescription(7, "description"), /description must be a string/);
  assertInvalid(() => normalizeDescription("a\tb", "description"), /control characters/);
});

test("nameKeyOf lower-cases, so names that differ only by capitals match", () => {
  assert.equal(nameKeyOf("Asha"), "asha");
  assert.equal(nameKeyOf("ASHA"), nameKeyOf("asha"));
  assert.notEqual(nameKeyOf("Asha"), nameKeyOf("Asha R"));
});

test("random names: trimming is stable and the key is lower-case (deterministic seed)", () => {
  const random = makeRandom(1234);
  const letters = "abcXYZ 019-_.é";
  for (let run = 0; run < 2000; run++) {
    const length = random.nextInt(1, 40);
    let core = "";
    for (let index = 0; index < length; index++) {
      core += letters[random.nextInt(0, letters.length - 1)];
    }
    const padded = " ".repeat(random.nextInt(0, 3)) + core + " ".repeat(random.nextInt(0, 3));

    if (core.trim() === "") {
      assertInvalid(() => normalizeName(padded, "name"), /must not be empty/);
      continue;
    }
    const once = normalizeName(padded, "name");
    assert.equal(once, core.trim());
    assert.equal(normalizeName(once, "name"), once, "normalizing twice changes nothing");
    assert.equal(nameKeyOf(once), once.toLowerCase());
  }
});
