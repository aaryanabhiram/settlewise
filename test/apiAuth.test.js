// Registering, logging in and out, the session cookie, the login rate limit and the same-origin
// check, tested over real HTTP against a real MongoDB.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";

import { startApiTest, stopApiTest, TEST_PASSWORD } from "./apiHarness.js";
import { Session } from "../src/db/sessionModel.js";
import { User } from "../src/db/userModel.js";

const HEX_ID = /^[0-9a-f]{24}$/;
const SESSION_SECONDS = 30 * 24 * 60 * 60;

let running;
let counter = 0;

before(async () => {
  running = await startApiTest();
}, { timeout: 600000 });

after(async () => {
  await stopApiTest(running);
});

// A new email for every test, because the login limiter remembers failures across the file.
function freshEmail(label = "person") {
  counter += 1;
  return `${label}${counter}@example.com`;
}

function assertError(response, status, code, messagePattern) {
  assert.equal(response.status, status, response.text);
  assert.deepEqual(Object.keys(response.body), ["error"]);
  assert.deepEqual(Object.keys(response.body.error).sort(), ["code", "message"]);
  assert.equal(response.body.error.code, code);
  assert.match(response.body.error.message, messagePattern);
}

function setCookieOf(response) {
  return response.headers.getSetCookie();
}

async function register(email = freshEmail(), displayName = "Dina") {
  const caller = running.makeCaller();
  const response = await caller.call("POST", "/auth/register", { email, displayName, password: TEST_PASSWORD });
  return { ...caller, response, email };
}

// ---------- registering ----------

test("POST /auth/register: 201, the user (without any password), and a session cookie", async () => {
  const { response } = await register("Dina@Example.com", "  Dina ");
  assert.equal(response.status, 201, response.text);
  assert.deepEqual(Object.keys(response.body), ["user"]);
  assert.deepEqual(Object.keys(response.body.user).sort(), ["createdAt", "displayName", "email", "id"]);
  assert.match(response.body.user.id, HEX_ID);
  assert.equal(response.body.user.email, "dina@example.com");
  assert.equal(response.body.user.displayName, "Dina");
  assert.doesNotMatch(response.text, /password|scrypt|hash/i);
});

test("the session cookie is HttpOnly, SameSite=Lax, for the whole site, lasts 30 days and is not Secure by default", async () => {
  const { response } = await register();
  const cookies = setCookieOf(response);
  assert.equal(cookies.length, 1);
  const [pair, ...attributes] = cookies[0].split("; ");
  assert.match(pair, /^sid=[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(attributes, ["Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${SESSION_SECONDS}`]);
});

test("registering logs the new user in: /auth/me answers with them straight away", async () => {
  const { call, response } = await register();
  const me = await call("GET", "/auth/me");
  assert.equal(me.status, 200);
  assert.deepEqual(me.body.user, response.body.user);
});

test("registering creates a session that is stored only as a hash of the cookie's token", async () => {
  const { response } = await register();
  const token = setCookieOf(response)[0].split(";")[0].slice("sid=".length);
  const stored = await Session.find({ userId: response.body.user.id }).lean();
  assert.equal(stored.length, 1);
  assert.notEqual(stored[0].tokenHash, token);
  assert.doesNotMatch(JSON.stringify(stored), new RegExp(token));
});

test("POST /auth/register: invalid input is 400 with the error shape; nothing is created", async () => {
  const call = running.makeCaller().call;
  const good = { email: freshEmail(), displayName: "Dina", password: TEST_PASSWORD };
  const countBefore = await User.countDocuments();

  assertError(await call("POST", "/auth/register", { ...good, email: "nonsense" }), 400, "invalid_input", /name@example\.com/);
  assertError(await call("POST", "/auth/register", { ...good, email: undefined }), 400, "invalid_input", /email must be a string/);
  assertError(await call("POST", "/auth/register", { ...good, displayName: "  " }), 400, "invalid_input", /display name must not be empty/);
  assertError(await call("POST", "/auth/register", { ...good, displayName: 7 }), 400, "invalid_input", /display name must be a string/);
  assertError(await call("POST", "/auth/register", { ...good, password: "short" }), 400, "invalid_input", /at least 10 characters/);
  assertError(await call("POST", "/auth/register", { ...good, password: undefined }), 400, "invalid_input", /password must be a string/);
  assertError(await call("POST", "/auth/register", { ...good, password: "x".repeat(300) }), 400, "invalid_input", /at most 256 bytes/);
  assertError(await call("POST", "/auth/register", [good]), 400, "invalid_input", /JSON object/);
  assert.equal(await User.countDocuments(), countBefore);
});

test("a refused registration sets no cookie", async () => {
  const response = await running.makeCaller().call("POST", "/auth/register", { email: "bad", displayName: "D", password: TEST_PASSWORD });
  assert.equal(response.status, 400);
  assert.deepEqual(setCookieOf(response), []);
});

test("POST /auth/register: an address that already has an account is 409, whatever its capitals", async () => {
  const email = freshEmail("taken");
  await register(email);
  assertError(await running.makeCaller().call("POST", "/auth/register", { email: email.toUpperCase(), displayName: "Other", password: TEST_PASSWORD }), 409, "conflict", /already exists/);
});

test("ten simultaneous registrations of one address over HTTP: exactly one 201, nine 409", async () => {
  const email = freshEmail("race");
  const responses = await Promise.all(
    Array.from({ length: 10 }, () => running.makeCaller().call("POST", "/auth/register", { email, displayName: "Race", password: TEST_PASSWORD }))
  );
  assert.equal(responses.filter((response) => response.status === 201).length, 1);
  assert.equal(responses.filter((response) => response.status === 409).length, 9);
  assert.equal(await User.countDocuments({ email }), 1);
});

// ---------- logging in ----------

test("POST /auth/login: 200, the user and a new session cookie", async () => {
  const { email, response: registered } = await register();
  const caller = running.makeCaller();
  const response = await caller.call("POST", "/auth/login", { email: email.toUpperCase(), password: TEST_PASSWORD });
  assert.equal(response.status, 200, response.text);
  assert.deepEqual(response.body.user, registered.body.user);
  assert.equal(setCookieOf(response).length, 1);
  assert.equal((await caller.call("GET", "/auth/me")).body.user.id, registered.body.user.id);
});

test("every login gets a new token (a session id is never reused or chosen by the client)", async () => {
  const { email } = await register();
  const tokens = new Set();
  for (let number = 0; number < 3; number++) {
    const response = await running.makeCaller().call("POST", "/auth/login", { email, password: TEST_PASSWORD });
    tokens.add(setCookieOf(response)[0].split(";")[0]);
  }
  assert.equal(tokens.size, 3);
});

test("a session id sent by the client is ignored when logging in: a fresh one is issued", async () => {
  const { email } = await register();
  const chosen = "A".repeat(43);
  const response = await running.makeCaller().call("POST", "/auth/login", { email, password: TEST_PASSWORD }, { headers: { Cookie: `sid=${chosen}` } });
  assert.equal(response.status, 200);
  assert.notEqual(setCookieOf(response)[0].split(";")[0], `sid=${chosen}`);
});

test("a wrong password and an unknown address get the same answer: 401, same message, no cookie", async () => {
  const { email } = await register();
  const call = running.makeCaller().call;
  const wrongPassword = await call("POST", "/auth/login", { email, password: "not the password" });
  const unknownAddress = await call("POST", "/auth/login", { email: freshEmail("ghost"), password: TEST_PASSWORD });
  assertError(wrongPassword, 401, "unauthenticated", /email or password is incorrect/);
  assertError(unknownAddress, 401, "unauthenticated", /email or password is incorrect/);
  assert.equal(wrongPassword.body.error.message, unknownAddress.body.error.message);
  assert.deepEqual(setCookieOf(wrongPassword), []);
  assert.deepEqual(setCookieOf(unknownAddress), []);
});

test("login input that is not an email and password is a failed login, never a crash or a 500", async () => {
  const call = running.makeCaller().call;
  for (const body of [{}, { email: "x" }, { email: 5, password: 5 }, { email: { $ne: "" }, password: { $ne: "" } }, { email: ["a@b.co"], password: ["x"] }]) {
    const response = await call("POST", "/auth/login", body);
    assert.equal(response.status, 401, JSON.stringify(body) + " " + response.text);
  }
});

test("POST /auth/login without a JSON object body is 400", async () => {
  const response = await running.makeCaller().call("POST", "/auth/login", undefined);
  assertError(response, 400, "invalid_input", /JSON object/);
});

// ---------- who am I ----------

test("GET /auth/me without a login is 401 unauthenticated", async () => {
  assertError(await running.anonymousCall("GET", "/auth/me"), 401, "unauthenticated", /not logged in/);
});

test("garbage, shortened or never-issued cookies are not a login", async () => {
  const call = running.makeCaller().call;
  for (const cookie of ["sid=", "sid=abc", `sid=${"A".repeat(43)}`, `sid=${"A".repeat(44)}`, "other=1", "sid=%00", "garbage"]) {
    const response = await call("GET", "/auth/me", undefined, { headers: { Cookie: cookie } });
    assert.equal(response.status, 401, cookie);
  }
});

test("an expired session is not a login", async () => {
  const { call, response } = await register();
  assert.equal((await call("GET", "/auth/me")).status, 200);
  await Session.updateMany({ userId: response.body.user.id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  assertError(await call("GET", "/auth/me"), 401, "unauthenticated", /not logged in/);
});

// ---------- logging out ----------

test("POST /auth/logout ends the session: the cookie is cleared and the old token stops working", async () => {
  const { call, jar, response: registered } = await register();
  const token = jar.cookies.get("sid");
  const response = await call("POST", "/auth/logout");
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { loggedOut: true });
  assert.deepEqual(setCookieOf(response)[0].split("; "), ["sid=", "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"]);
  assert.equal(jar.cookies.has("sid"), false, "the browser forgets the cookie");

  // even a browser that kept the old token (a copied cookie) is not logged in any more
  const replay = await running.makeCaller().call("GET", "/auth/me", undefined, { headers: { Cookie: `sid=${token}` } });
  assert.equal(replay.status, 401);
  assert.equal(await Session.countDocuments({ userId: registered.body.user.id }), 0);
});

test("logging out without being logged in is harmless: 200 and the cookie is cleared", async () => {
  const response = await running.anonymousCall("POST", "/auth/logout");
  assert.equal(response.status, 200);
  assert.equal(setCookieOf(response).length, 1);
});

test("logging out ends only that session; the same user's other session keeps working", async () => {
  const { email, call: firstCall } = await register();
  const second = running.makeCaller();
  await second.call("POST", "/auth/login", { email, password: TEST_PASSWORD });
  await firstCall("POST", "/auth/logout");
  assert.equal((await firstCall("GET", "/auth/me")).status, 401);
  assert.equal((await second.call("GET", "/auth/me")).status, 200);
});

// ---------- the login rate limit ----------

test("after 8 failed logins the account is locked for that caller: 429 with Retry-After, even for the right password", async () => {
  const { email } = await register(freshEmail("limit"));
  const call = running.makeCaller().call;
  for (let attempt = 1; attempt <= 8; attempt++) {
    assert.equal((await call("POST", "/auth/login", { email, password: `wrong password ${attempt}` })).status, 401);
  }
  const blocked = await call("POST", "/auth/login", { email, password: TEST_PASSWORD });
  assertError(blocked, 429, "rate_limited", /too many failed attempts/);
  const wait = Number(blocked.headers.get("retry-after"));
  assert.ok(Number.isInteger(wait) && wait > 0 && wait <= 15 * 60, `Retry-After ${wait}`);
  assert.deepEqual(setCookieOf(blocked), []);
});

test("the lock is per email address: another account is not affected", async () => {
  const locked = await register(freshEmail("locked"));
  const other = await register(freshEmail("other"));
  const call = running.makeCaller().call;
  for (let attempt = 0; attempt < 8; attempt++) {
    await call("POST", "/auth/login", { email: locked.email, password: "wrong password!!" });
  }
  assert.equal((await call("POST", "/auth/login", { email: locked.email, password: TEST_PASSWORD })).status, 429);
  assert.equal((await call("POST", "/auth/login", { email: other.email, password: TEST_PASSWORD })).status, 200);
});

test("the lock is not about capital letters: the same address typed differently counts as one", async () => {
  const { email } = await register(freshEmail("caps"));
  const call = running.makeCaller().call;
  for (let attempt = 0; attempt < 8; attempt++) {
    await call("POST", "/auth/login", { email: attempt % 2 ? email.toUpperCase() : ` ${email} `, password: "wrong password!!" });
  }
  assert.equal((await call("POST", "/auth/login", { email, password: TEST_PASSWORD })).status, 429);
});

test("a correct login resets the count: seven failures, a success, seven more failures are not a lock", async () => {
  const { email } = await register(freshEmail("reset"));
  const call = running.makeCaller().call;
  for (let attempt = 0; attempt < 7; attempt++) await call("POST", "/auth/login", { email, password: "wrong password!!" });
  assert.equal((await call("POST", "/auth/login", { email, password: TEST_PASSWORD })).status, 200);
  for (let attempt = 0; attempt < 7; attempt++) await call("POST", "/auth/login", { email, password: "wrong password!!" });
  assert.equal((await call("POST", "/auth/login", { email, password: TEST_PASSWORD })).status, 200);
});

test("logins for addresses that do not exist are counted too (so unknown and known addresses behave alike)", async () => {
  const ghost = freshEmail("ghost");
  const call = running.makeCaller().call;
  for (let attempt = 0; attempt < 8; attempt++) await call("POST", "/auth/login", { email: ghost, password: "wrong password!!" });
  assertError(await call("POST", "/auth/login", { email: ghost, password: "wrong password!!" }), 429, "rate_limited", /too many/);
});

// ---------- the same-origin check ----------

test("a request that changes something and names another website as its origin is 403", async () => {
  const call = running.makeCaller().call;
  for (const path of ["/auth/register", "/auth/login", "/auth/logout"]) {
    const response = await call("POST", path, { email: freshEmail(), displayName: "X", password: TEST_PASSWORD }, { headers: { Origin: "https://evil.example" } });
    assertError(response, 403, "forbidden", /other websites/);
  }
});

test("an Origin of null (a sandboxed page) or one that is not a URL is refused", async () => {
  const call = running.makeCaller().call;
  for (const origin of ["null", "not a url", "http://", ""]) {
    const response = await call("POST", "/auth/logout", undefined, { headers: { Origin: origin } });
    assert.equal(response.status, 403, JSON.stringify(origin));
  }
});

test("a different port or a different host is another origin and is refused", async () => {
  const call = running.makeCaller().call;
  const port = new URL(running.baseUrl).port;
  for (const origin of ["http://127.0.0.1:1", `http://127.0.0.2:${port}`, `http://localhost:${port}`]) {
    assert.equal((await call("POST", "/auth/logout", undefined, { headers: { Origin: origin } })).status, 403, origin);
  }
});

test("a request whose Origin is this server's own address is accepted, and so is one with no Origin", async () => {
  const call = running.makeCaller().call;
  assert.equal((await call("POST", "/auth/logout", undefined, { headers: { Origin: running.baseUrl } })).status, 200);
  assert.equal((await call("POST", "/auth/logout")).status, 200);
});

test("a foreign Origin is refused before anything is changed: a forged logout does not log the user out", async () => {
  const { call } = await register();
  assert.equal((await call("POST", "/auth/logout", undefined, { headers: { Origin: "https://evil.example" } })).status, 403);
  assert.equal((await call("GET", "/auth/me")).status, 200, "still logged in");
});

test("a foreign Origin on a request that only reads is not refused by this check (CORS keeps the answer from the other site)", async () => {
  const { call } = await register();
  const response = await call("GET", "/auth/me", undefined, { headers: { Origin: "https://evil.example" } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), null, "no CORS permission is ever given");
});

// ---------- everything else needs a login ----------

test("every route except /health and the /auth routes is 401 without a login (existing and unknown paths alike)", async () => {
  const id = "0123456789abcdef01234567";
  const routes = [
    ["GET", "/groups"], ["POST", "/groups"], ["GET", `/groups/${id}`], ["POST", `/groups/${id}/members`],
    ["GET", `/groups/${id}/balances`], ["GET", `/groups/${id}/suggested-payments`],
    ["POST", `/groups/${id}/expenses`], ["GET", `/groups/${id}/expenses`],
    ["GET", `/expenses/${id}`], ["PUT", `/expenses/${id}`], ["POST", `/expenses/${id}/void`],
    ["POST", `/groups/${id}/settlements`], ["GET", `/groups/${id}/settlements`], ["POST", `/settlements/${id}/void`],
    ["GET", "/nothing-here"], ["DELETE", "/groups"], ["GET", "/auth/nothing"],
  ];
  for (const [method, path] of routes) {
    const response = await running.anonymousCall(method, path, method === "GET" ? undefined : {});
    assertError(response, 401, "unauthenticated", /log in/);
  }
});

test("/health needs no login", async () => {
  const response = await running.anonymousCall("GET", "/health");
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { status: "ok", suggestions: "rules" });
});

test("the 401 for a request with a body is decided before the body is read: bad JSON from a stranger is still a 400 about the JSON", async () => {
  // the body parser runs before the login check, so unreadable bodies are refused first; this pins that order
  const response = await running.anonymousCall("POST", "/groups", undefined, { rawBody: "{not json" });
  assert.equal(response.status, 400);
});

test("auth responses are not cacheable", async () => {
  const { response, call } = await register();
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal((await call("GET", "/auth/me")).headers.get("cache-control"), "no-store");
});
