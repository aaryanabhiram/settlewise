import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_COST,
  MAX_COST,
  MAX_PASSWORD_BYTES,
  MIN_PASSWORD_LENGTH,
  checkPasswordRules,
  hashPassword,
  verifyPassword,
} from "../src/auth/passwords.js";

const CHEAP = 10; // quick for tests; the default cost is for real use

// ---------- the rules for choosing a password ----------

test("checkPasswordRules accepts a password of at least 10 characters, spaces and all", () => {
  assert.doesNotThrow(() => checkPasswordRules("a".repeat(MIN_PASSWORD_LENGTH)));
  assert.doesNotThrow(() => checkPasswordRules("correct horse battery staple"));
  assert.doesNotThrow(() => checkPasswordRules("ünïcödé pässwörd ✓"));
});

test("checkPasswordRules refuses a password that is too short", () => {
  assert.throws(() => checkPasswordRules("a".repeat(MIN_PASSWORD_LENGTH - 1)), /at least 10 characters/);
  assert.throws(() => checkPasswordRules(""), /at least 10 characters/);
});

test("checkPasswordRules refuses a password that is only spaces", () => {
  assert.throws(() => checkPasswordRules(" ".repeat(20)), /only spaces/);
});

test("checkPasswordRules refuses a password longer than 256 bytes (counted in bytes, not characters)", () => {
  assert.doesNotThrow(() => checkPasswordRules("a".repeat(MAX_PASSWORD_BYTES)));
  assert.throws(() => checkPasswordRules("a".repeat(MAX_PASSWORD_BYTES + 1)), /at most 256 bytes/);
  // 100 characters of 3 bytes each: short in characters, too long in bytes
  assert.throws(() => checkPasswordRules("€".repeat(100)), /at most 256 bytes/);
});

test("checkPasswordRules refuses values that are not text", () => {
  for (const value of [undefined, null, 1234567890, {}, ["abcdefghij"]]) {
    assert.throws(() => checkPasswordRules(value), /password must be a string/);
  }
});

// ---------- hashing and checking ----------

test("a stored password has the form scrypt$cost$salt$hash and does not contain the password", async () => {
  const stored = await hashPassword("correct horse battery", CHEAP);
  const parts = stored.split("$");
  assert.equal(parts.length, 4);
  assert.equal(parts[0], "scrypt");
  assert.equal(parts[1], String(CHEAP));
  assert.equal(Buffer.from(parts[2], "base64").length, 16, "16 random bytes of salt");
  assert.equal(Buffer.from(parts[3], "base64").length, 64, "64 bytes of scrypt output");
  assert.ok(!stored.includes("correct"));
});

test("the right password verifies and a wrong one does not", async () => {
  const stored = await hashPassword("correct horse battery", CHEAP);
  assert.equal(await verifyPassword("correct horse battery", stored), true);
  assert.equal(await verifyPassword("correct horse batterY", stored), false);
  assert.equal(await verifyPassword("", stored), false);
  assert.equal(await verifyPassword("correct horse battery ", stored), false, "a trailing space is a different password");
});

test("the same password hashed twice gives different results (random salt), and both verify", async () => {
  const first = await hashPassword("correct horse battery", CHEAP);
  const second = await hashPassword("correct horse battery", CHEAP);
  assert.notEqual(first, second);
  assert.equal(await verifyPassword("correct horse battery", first), true);
  assert.equal(await verifyPassword("correct horse battery", second), true);
});

test("the cost is stored with the result, so passwords made at another cost still verify", async () => {
  const cheap = await hashPassword("correct horse battery", 8);
  const dearer = await hashPassword("correct horse battery", 11);
  assert.match(cheap, /^scrypt\$8\$/);
  assert.match(dearer, /^scrypt\$11\$/);
  assert.equal(await verifyPassword("correct horse battery", cheap), true);
  assert.equal(await verifyPassword("correct horse battery", dearer), true);
});

test("the default cost is 16 (2^16 steps, about 64 MiB of memory per hash)", () => {
  assert.equal(DEFAULT_COST, 16);
});

test("a damaged stored value is simply no match, never an error", async () => {
  const good = await hashPassword("correct horse battery", CHEAP);
  const [scheme, cost, salt, hash] = good.split("$");
  const damaged = [
    undefined,
    null,
    "",
    "plain text",
    "scrypt$10$onlythree",
    `${scheme}$${cost}$${salt}`,
    `${scheme}$${cost}$${salt}$${hash}$extra`,
    `bcrypt$${cost}$${salt}$${hash}`,
    `${scheme}$abc$${salt}$${hash}`,
    `${scheme}$0$${salt}$${hash}`,
    `${scheme}$${MAX_COST + 1}$${salt}$${hash}`, // a huge cost must not make the server do huge work
    `${scheme}$${cost}$${salt.slice(0, 4)}$${hash}`,
    `${scheme}$${cost}$${salt}$${hash.slice(0, 10)}`,
    12345,
    {},
  ];
  for (const stored of damaged) {
    assert.equal(await verifyPassword("correct horse battery", stored), false, String(stored));
  }
});

test("verifyPassword with something that is not a password is no match", async () => {
  const stored = await hashPassword("correct horse battery", CHEAP);
  for (const value of [undefined, null, 5, {}, ["correct horse battery"]]) {
    assert.equal(await verifyPassword(value, stored), false);
  }
});

test("a tampered hash does not verify", async () => {
  const stored = await hashPassword("correct horse battery", CHEAP);
  const parts = stored.split("$");
  const hash = Buffer.from(parts[3], "base64");
  hash[0] ^= 1; // flip one bit
  parts[3] = hash.toString("base64");
  assert.equal(await verifyPassword("correct horse battery", parts.join("$")), false);
});
