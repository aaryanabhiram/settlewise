// With the Secure option switched on, the login cookie is marked Secure. This needs its own server,
// so it has its own file (each test file runs in its own process).

import { test, before, after } from "node:test";
import assert from "node:assert/strict";

import { startApiTest, stopApiTest, TEST_PASSWORD } from "./apiHarness.js";

let running;

before(async () => {
  running = await startApiTest({ secureCookies: true });
}, { timeout: 600000 });

after(async () => {
  await stopApiTest(running);
});

test("with secureCookies on, the session cookie is marked Secure", async () => {
  const caller = running.makeCaller();
  const registered = await caller.call("POST", "/auth/register", { email: "sue@example.com", displayName: "Sue", password: TEST_PASSWORD });
  assert.equal(registered.status, 201);
  assert.deepEqual(registered.headers.getSetCookie()[0].split("; ").slice(1), ["Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=2592000", "Secure"]);
});

test("with secureCookies on, the cookie that ends a session is marked Secure too", async () => {
  const loggedOut = await running.anonymousCall("POST", "/auth/logout");
  assert.deepEqual(loggedOut.headers.getSetCookie()[0].split("; "), ["sid=", "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0", "Secure"]);
});
