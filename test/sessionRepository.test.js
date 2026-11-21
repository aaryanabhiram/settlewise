// Login sessions, against a real MongoDB server started for this file.

import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { startTestDatabase, stopTestDatabase, emptyAllCollections } from "./dbHarness.js";
import { Session } from "../src/db/sessionModel.js";
import { SESSION_LIFETIME_MS, createSession, deleteSession, getSessionUser } from "../src/db/sessionRepository.js";
import { createUser } from "../src/db/userRepository.js";

let database;
let asha;

before(async () => {
  database = await startTestDatabase();
}, { timeout: 600000 });

afterEach(async () => {
  await emptyAllCollections();
  asha = undefined;
});

after(async () => {
  await stopTestDatabase(database);
});

async function ashaUser() {
  asha ??= await createUser({ email: "asha@example.com", displayName: "Asha", passwordHash: "x" });
  return asha;
}

test("a session lasts 30 days", () => {
  assert.equal(SESSION_LIFETIME_MS, 30 * 24 * 60 * 60 * 1000);
});

test("createSession gives a 43-character URL-safe token and the time the session ends", async () => {
  const user = await ashaUser();
  const before = Date.now();
  const session = await createSession(user.id);
  assert.match(session.token, /^[A-Za-z0-9_-]{43}$/);
  assert.ok(session.expiresAt instanceof Date);
  assert.ok(Math.abs(session.expiresAt.getTime() - (before + SESSION_LIFETIME_MS)) < 5000);
});

test("every session gets a different token (200 in a row, none repeated)", async () => {
  const user = await ashaUser();
  const tokens = new Set();
  for (let number = 0; number < 200; number++) {
    tokens.add((await createSession(user.id)).token);
  }
  assert.equal(tokens.size, 200);
});

test("only the SHA-256 of the token is stored, never the token", async () => {
  const user = await ashaUser();
  const { token } = await createSession(user.id);
  const stored = await Session.find().lean();
  assert.equal(stored.length, 1);
  assert.equal(stored[0].tokenHash, createHash("sha256").update(token).digest("hex"));
  assert.ok(!JSON.stringify(stored[0]).includes(token));
  assert.equal(String(stored[0].userId), user.id);
});

test("getSessionUser returns the user the token belongs to", async () => {
  const user = await ashaUser();
  const { token } = await createSession(user.id);
  assert.deepEqual(await getSessionUser(token), user);
});

test("two users have separate sessions", async () => {
  const asha = await ashaUser();
  const bela = await createUser({ email: "bela@example.com", displayName: "Bela", passwordHash: "x" });
  const ashaToken = (await createSession(asha.id)).token;
  const belaToken = (await createSession(bela.id)).token;
  assert.equal((await getSessionUser(ashaToken)).id, asha.id);
  assert.equal((await getSessionUser(belaToken)).id, bela.id);
});

test("a token that was never issued finds nobody", async () => {
  await ashaUser();
  assert.equal(await getSessionUser("A".repeat(43)), null);
});

test("text that cannot be a token finds nobody without any lookup", async () => {
  for (const value of [undefined, null, "", "short", "A".repeat(42), "A".repeat(44), `${"A".repeat(42)}!`, 5, {}, { $ne: "x" }]) {
    assert.equal(await getSessionUser(value), null, String(value));
  }
});

test("an expired session finds nobody, even if MongoDB has not cleaned it up yet", async () => {
  const user = await ashaUser();
  const issuedAt = Date.now();
  const { token } = await createSession(user.id, { lifetimeMs: 60_000, now: () => issuedAt });
  assert.equal((await getSessionUser(token, { now: () => issuedAt + 59_999 })).id, user.id);
  assert.equal(await getSessionUser(token, { now: () => issuedAt + 60_000 }), null, "expired at the very moment it ends");
  assert.equal(await getSessionUser(token, { now: () => issuedAt + 120_000 }), null);
  assert.equal(await Session.countDocuments(), 1, "the record is still stored; the lookup just refuses it");
});

test("a session whose user no longer exists finds nobody", async () => {
  const user = await ashaUser();
  const { token } = await createSession(user.id);
  await Session.updateOne({}, { $set: { userId: "0123456789abcdef01234567" } });
  assert.equal(await getSessionUser(token), null);
});

test("deleteSession ends the session; the token stops working", async () => {
  const user = await ashaUser();
  const first = await createSession(user.id);
  const second = await createSession(user.id);
  await deleteSession(first.token);
  assert.equal(await getSessionUser(first.token), null);
  assert.equal((await getSessionUser(second.token)).id, user.id, "the other session is untouched");
});

test("deleteSession for a token that is not a session, or not a token, does nothing", async () => {
  const user = await ashaUser();
  const { token } = await createSession(user.id);
  for (const value of ["A".repeat(43), "nope", undefined, null, 5, {}]) {
    await deleteSession(value);
  }
  assert.equal((await getSessionUser(token)).id, user.id);
});

test("the sessions collection has a unique index on the token hash and an expiry index", async () => {
  await Session.init();
  const indexes = await Session.collection.indexes();
  const byKey = Object.fromEntries(indexes.map((index) => [Object.keys(index.key).join(","), index]));
  assert.equal(byKey.tokenHash.unique, true);
  assert.equal(byKey.expiresAt.expireAfterSeconds, 0);
});
