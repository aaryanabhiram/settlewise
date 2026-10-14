import { test } from "node:test";
import assert from "node:assert/strict";

import { assertPaise, parseRupeesToPaise, formatPaise } from "../src/money.js";
import { makeRandom } from "./prng.js";

const MAX_SAFE_PAISE = Number.MAX_SAFE_INTEGER; // 9007199254740991

test("parseRupeesToPaise accepts whole rupees and one or two decimals", () => {
  const cases = [
    ["0", 0],
    ["0.00", 0],
    ["0.5", 50],
    ["0.05", 5],
    ["0.50", 50],
    ["1", 100],
    ["12.5", 1250],
    ["12.50", 1250],
    ["12.05", 1205],
    ["100", 10000],
    ["1234567.89", 123456789],
  ];
  for (const [text, expected] of cases) {
    assert.equal(parseRupeesToPaise(text), expected, `parsing "${text}"`);
  }
});

test("parseRupeesToPaise avoids the floating-point traps", () => {
  // 19.99 * 100 is 1998.9999999999998 in floating point; text parsing is exact.
  assert.equal(parseRupeesToPaise("19.99"), 1999);
  assert.equal(parseRupeesToPaise("0.29"), 29);
  assert.equal(parseRupeesToPaise("1.15"), 115);
});

test("parseRupeesToPaise rejects malformed text", () => {
  const badText = [
    "",
    " ",
    "abc",
    "12.",
    ".5",
    ".",
    "1.234",
    "1.2.3",
    "-1",
    "-0",
    "+5",
    "1,000",
    "1 000",
    " 5",
    "5 ",
    "5\n",
    "007",
    "00.50",
    "1e3",
    "0x10",
    "NaN",
    "Infinity",
    "١٢",
  ];
  for (const text of badText) {
    assert.throws(() => parseRupeesToPaise(text), /invalid rupee amount/, `rejecting "${text}"`);
  }
});

test("parseRupeesToPaise rejects values that are not strings", () => {
  for (const value of [12.5, 12, null, undefined, {}, [], true]) {
    assert.throws(() => parseRupeesToPaise(value), /must be a string/);
  }
});

test("parseRupeesToPaise accepts the largest safe amount and rejects one paise more", () => {
  // 9007199254740991 paise = 90071992547409.91 rupees
  assert.equal(parseRupeesToPaise("90071992547409.91"), MAX_SAFE_PAISE);
  assert.throws(() => parseRupeesToPaise("90071992547409.92"), /too large/);
  assert.throws(() => parseRupeesToPaise("90071992547410"), /too large/);
  assert.throws(() => parseRupeesToPaise("99999999999999999999999999"), /too large/);
});

test("assertPaise accepts non-negative safe integers", () => {
  for (const value of [0, 1, 100, 123456789, MAX_SAFE_PAISE]) {
    assert.doesNotThrow(() => assertPaise(value));
  }
});

test("assertPaise rejects everything else", () => {
  const badValues = [-1, 1.5, 0.1, NaN, Infinity, -Infinity, MAX_SAFE_PAISE + 1, "100", null, undefined, {}, [], true];
  for (const value of badValues) {
    assert.throws(() => assertPaise(value), /amount must/, `rejecting ${String(value)}`);
  }
});

test("assertPaise uses the label in its error message", () => {
  assert.throws(() => assertPaise(-5, "total"), /total must not be negative/);
});

test("formatPaise prints rupees and two-digit paise", () => {
  const cases = [
    [0, "₹0.00"],
    [5, "₹0.05"],
    [50, "₹0.50"],
    [100, "₹1.00"],
    [1250, "₹12.50"],
    [1205, "₹12.05"],
    [123456789, "₹1234567.89"],
    [MAX_SAFE_PAISE, "₹90071992547409.91"],
  ];
  for (const [paise, expected] of cases) {
    assert.equal(formatPaise(paise), expected);
  }
});

test("formatPaise rejects invalid paise values", () => {
  for (const value of [-1, 1.5, NaN, "100", MAX_SAFE_PAISE + 1]) {
    assert.throws(() => formatPaise(value));
  }
});

test("random paise values survive format then parse (deterministic seed)", () => {
  const random = makeRandom(20260101);
  for (let run = 0; run < 2000; run++) {
    // Mix of small values and values with up to 15 digits.
    const digits = random.nextInt(1, 15);
    const paise = random.nextInt(0, Math.min(10 ** digits, MAX_SAFE_PAISE));
    const text = formatPaise(paise).slice(1); // drop the ₹ sign
    assert.equal(parseRupeesToPaise(text), paise, `round trip of ${paise}`);
  }
});
