// User storage, against a real MongoDB server started for this file.

import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";

import { startTestDatabase, stopTestDatabase, emptyAllCollections } from "./dbHarness.js";
import { User } from "../src/db/userModel.js";
import { createUser, findUserByEmail, findUserForLogin, getUserById } from "../src/db/userRepository.js";
import { AppError, ErrorCode } from "../src/errors.js";

const HEX_ID = /^[0-9a-f]{24}$/;
const MISSING_ID = "0123456789abcdef01234567";
const HASH = "scrypt$10$AAAAAAAAAAAAAAAAAAAAAA==$" + "A".repeat(86) + "=="; // any text: the repository does not look at it

let database;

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

test("createUser stores the account and returns a plain object without the password", async () => {
  const user = await createUser({ email: "Asha@Example.com", displayName: "  Asha ", passwordHash: HASH });

  assert.match(user.id, HEX_ID);
  assert.equal(user.email, "asha@example.com", "the address is stored in lower case");
  assert.equal(user.displayName, "Asha", "the name is trimmed");
  assert.ok(user.createdAt instanceof Date);
  assert.deepEqual(Object.keys(user).sort(), ["createdAt", "displayName", "email", "id"]);
  assert.equal(Object.getPrototypeOf(user), Object.prototype);
  assert.ok(!JSON.stringify(user).includes("scrypt"), "no trace of the stored password");
});

test("what is stored is the hash that was given, and nothing else about the password", async () => {
  await createUser({ email: "a@example.com", displayName: "A", passwordHash: HASH });
  const stored = await User.findOne({ email: "a@example.com" }).lean();
  assert.equal(stored.passwordHash, HASH);
  assert.deepEqual(Object.keys(stored).sort(), ["__v", "_id", "createdAt", "displayName", "email", "passwordHash", "updatedAt"]);
});

test("createUser refuses a bad email or display name", async () => {
  await assertAppError(createUser({ email: "nope", displayName: "A", passwordHash: HASH }), ErrorCode.INVALID_INPUT, /name@example\.com/);
  await assertAppError(createUser({ email: "a@example.com", displayName: "  ", passwordHash: HASH }), ErrorCode.INVALID_INPUT, /display name must not be empty/);
  await assertAppError(createUser({ email: "a@example.com", displayName: 5, passwordHash: HASH }), ErrorCode.INVALID_INPUT, /display name must be a string/);
  assert.equal(await User.countDocuments(), 0);
});

test("two accounts cannot share an address, whatever the capital letters or spaces", async () => {
  await createUser({ email: "asha@example.com", displayName: "Asha", passwordHash: HASH });
  for (const again of ["asha@example.com", "ASHA@EXAMPLE.COM", "  Asha@Example.com "]) {
    await assertAppError(createUser({ email: again, displayName: "Someone else", passwordHash: HASH }), ErrorCode.CONFLICT, /already exists/);
  }
  assert.equal(await User.countDocuments(), 1);
});

test("ten simultaneous registrations of one address: exactly one account", async () => {
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, (_, number) => createUser({ email: number % 2 ? "same@example.com" : "SAME@example.com", displayName: `N${number}`, passwordHash: HASH }))
  );
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  const refused = results.filter((result) => result.status === "rejected");
  assert.equal(refused.length, 9);
  for (const result of refused) {
    assert.equal(result.reason.code, ErrorCode.CONFLICT);
  }
  assert.equal(await User.countDocuments(), 1);
});

test("findUserForLogin returns the account and its stored password; nothing for an unknown address", async () => {
  const created = await createUser({ email: "asha@example.com", displayName: "Asha", passwordHash: HASH });
  const found = await findUserForLogin("  ASHA@example.com");
  assert.deepEqual(found.user, created);
  assert.equal(found.passwordHash, HASH);
  assert.equal(await findUserForLogin("nobody@example.com"), null);
});

test("findUserForLogin and findUserByEmail refuse text that is not an address (nothing is looked up)", async () => {
  await assertAppError(findUserForLogin("nope"), ErrorCode.INVALID_INPUT, /name@example\.com/);
  await assertAppError(findUserByEmail(undefined), ErrorCode.INVALID_INPUT, /email must be a string/);
});

test("findUserByEmail returns the plain account, or null", async () => {
  const created = await createUser({ email: "asha@example.com", displayName: "Asha", passwordHash: HASH });
  assert.deepEqual(await findUserByEmail("Asha@Example.com"), created);
  assert.equal(await findUserByEmail("nobody@example.com"), null);
});

test("an address cannot be used to match several accounts with query tricks", async () => {
  await createUser({ email: "asha@example.com", displayName: "Asha", passwordHash: HASH });
  // an object where text is expected is refused before any query is built
  await assertAppError(findUserByEmail({ $ne: "x" }), ErrorCode.INVALID_INPUT, /email must be a string/);
  await assertAppError(findUserForLogin({ $gt: "" }), ErrorCode.INVALID_INPUT, /email must be a string/);
});

test("getUserById returns the account or null, and refuses a malformed id", async () => {
  const created = await createUser({ email: "asha@example.com", displayName: "Asha", passwordHash: HASH });
  assert.deepEqual(await getUserById(created.id), created);
  assert.equal(await getUserById(MISSING_ID), null);
  await assertAppError(getUserById("abc"), ErrorCode.INVALID_INPUT, /user id must be a 24-character hex string/);
});
