// The account service (registering and checking logins), against a real MongoDB.
// The password cost is small so that the tests stay quick.

import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";

import { startTestDatabase, stopTestDatabase, emptyAllCollections } from "./dbHarness.js";
import { createAccountService } from "../src/accounts.js";
import { User } from "../src/db/userModel.js";
import { verifyPassword } from "../src/auth/passwords.js";
import { AppError, ErrorCode } from "../src/errors.js";

const PASSWORD = "correct horse battery";

let database;
const accounts = createAccountService({ cost: 10 });

before(async () => {
  database = await startTestDatabase();
}, { timeout: 600000 });

afterEach(async () => {
  await emptyAllCollections();
});

after(async () => {
  await stopTestDatabase(database);
});

async function assertAppError(promise, code, pattern) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof AppError, String(error));
    assert.equal(error.code, code);
    assert.match(error.message, pattern);
    return true;
  });
}

test("register creates the account; the password is stored only as a verifiable hash", async () => {
  const user = await accounts.register({ email: "Asha@Example.com", displayName: "Asha", password: PASSWORD });
  assert.equal(user.email, "asha@example.com");
  assert.equal(user.displayName, "Asha");

  const stored = await User.findById(user.id).lean();
  assert.ok(!stored.passwordHash.includes("horse"));
  assert.equal(await verifyPassword(PASSWORD, stored.passwordHash), true);
  assert.equal(await verifyPassword("wrong password", stored.passwordHash), false);
});

test("register refuses a bad email, display name or password, and stores nothing", async () => {
  await assertAppError(accounts.register({ email: "nope", displayName: "A", password: PASSWORD }), ErrorCode.INVALID_INPUT, /name@example\.com/);
  await assertAppError(accounts.register({ email: "a@example.com", displayName: "", password: PASSWORD }), ErrorCode.INVALID_INPUT, /display name/);
  await assertAppError(accounts.register({ email: "a@example.com", displayName: "A", password: "short" }), ErrorCode.INVALID_INPUT, /at least 10 characters/);
  await assertAppError(accounts.register({ email: "a@example.com", displayName: "A", password: undefined }), ErrorCode.INVALID_INPUT, /password must be a string/);
  assert.equal(await User.countDocuments(), 0);
});

test("register refuses an address that already has an account", async () => {
  await accounts.register({ email: "asha@example.com", displayName: "Asha", password: PASSWORD });
  await assertAppError(accounts.register({ email: "ASHA@example.com", displayName: "Other", password: PASSWORD }), ErrorCode.CONFLICT, /already exists/);
});

test("register checks everything that can be refused before it does the slow hashing", async () => {
  // a bad name must be refused quickly even with a very high cost (one hash would take seconds): the hashing never starts
  const slow = createAccountService({ cost: 18 });
  const started = Date.now();
  await assertAppError(slow.register({ email: "a@example.com", displayName: "   ", password: PASSWORD }), ErrorCode.INVALID_INPUT, /display name/);
  await assertAppError(slow.register({ email: "bad", displayName: "A", password: PASSWORD }), ErrorCode.INVALID_INPUT, /name@example\.com/);
  await assertAppError(slow.register({ email: "a@example.com", displayName: "A", password: "short" }), ErrorCode.INVALID_INPUT, /at least/);
  assert.ok(Date.now() - started < 1000, "refused without hashing");
});

test("logIn returns the user for the right email and password (any capitals in the email)", async () => {
  const created = await accounts.register({ email: "asha@example.com", displayName: "Asha", password: PASSWORD });
  assert.deepEqual(await accounts.logIn("ASHA@example.com", PASSWORD), created);
  assert.deepEqual(await accounts.logIn("  asha@example.com ", PASSWORD), created);
});

test("logIn returns null for a wrong password, an unknown address, or nonsense", async () => {
  await accounts.register({ email: "asha@example.com", displayName: "Asha", password: PASSWORD });
  assert.equal(await accounts.logIn("asha@example.com", "wrong password!!"), null);
  assert.equal(await accounts.logIn("nobody@example.com", PASSWORD), null);
  assert.equal(await accounts.logIn("not an address", PASSWORD), null);
  assert.equal(await accounts.logIn(undefined, PASSWORD), null);
  assert.equal(await accounts.logIn("asha@example.com", undefined), null);
  assert.equal(await accounts.logIn("asha@example.com", null), null);
  assert.equal(await accounts.logIn({ $ne: "" }, { $ne: "" }), null, "query tricks are just a failed login");
});

test("logIn takes about as long for an unknown address as for a wrong password (no timing tell)", async () => {
  // At a cost where hashing dominates the time, both answers cost one hash. The check is
  // deliberately loose (a factor of 3); it catches "unknown address returns instantly".
  const timed = createAccountService({ cost: 13 });
  await timed.register({ email: "asha@example.com", displayName: "Asha", password: PASSWORD });
  await timed.logIn("nobody@example.com", PASSWORD); // warms up the stand-in password

  async function take(email, password) {
    const started = process.hrtime.bigint();
    await timed.logIn(email, password);
    return Number(process.hrtime.bigint() - started) / 1e6;
  }
  const wrongPassword = await take("asha@example.com", "wrong password!!");
  const unknownAddress = await take("nobody@example.com", "wrong password!!");
  assert.ok(unknownAddress > wrongPassword / 3, `unknown address ${unknownAddress.toFixed(1)} ms vs wrong password ${wrongPassword.toFixed(1)} ms`);
  assert.ok(wrongPassword > unknownAddress / 3);
});

test("passwords with spaces and unusual characters work, and an account made at one cost logs in with a service at another", async () => {
  const odd = "pässwörd with spaces ✓ and “quotes”";
  const created = await accounts.register({ email: "odd@example.com", displayName: "Odd", password: odd });
  assert.deepEqual(await accounts.logIn("odd@example.com", odd), created);
  assert.equal(await accounts.logIn("odd@example.com", odd.toUpperCase()), null);

  const other = createAccountService({ cost: 9 });
  assert.deepEqual(await other.logIn("odd@example.com", odd), created, "the cost is read from the stored value");
});
