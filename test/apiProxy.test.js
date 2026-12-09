// Behind a proxy (TRUST_PROXY): which address counts as the caller's, and what a caller can fake.
//
// The login limit is per email and caller address. The tests send the header a proxy adds
// (X-Forwarded-For) together with forged ones, to a server that is told how many proxies stand
// in front of it. A real proxy appends the address it saw to the END of the header, so a caller
// can only forge what comes before that.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";

import { startApiTest, startExtraApp, stopApiTest, TEST_PASSWORD } from "./apiHarness.js";

let direct; // TRUST_PROXY=0: no proxy; forwarding headers are never believed
let behindOne; // TRUST_PROXY=1: one proxy; its entry is the last one

before(async () => {
  direct = await startApiTest({ trustProxy: 0 });
  behindOne = await startExtraApp({ trustProxy: 1 });
}, { timeout: 600000 });

after(async () => {
  try {
    if (behindOne) await behindOne.stop();
  } finally {
    if (direct) await stopApiTest(direct);
  }
});

let counter = 0;
function ghostEmail() {
  counter += 1;
  return `ghost${counter}@example.com`;
}

// Fails to log in `count` times as the same person, each time claiming (X-Forwarded-For) what
// `forwardedFor(attempt)` returns. Returns the statuses.
async function failedLogins(server, count, forwardedFor) {
  const email = ghostEmail();
  const statuses = [];
  for (let attempt = 1; attempt <= count; attempt += 1) {
    const response = await server.anonymousCall("POST", "/auth/login", { email, password: "wrong password!!" }, { headers: { "X-Forwarded-For": forwardedFor(attempt) } });
    statuses.push(response.status);
  }
  return statuses;
}

test("with no proxy configured, forged X-Forwarded-For headers do not get around the login limit", async () => {
  const statuses = await failedLogins(direct, 10, (attempt) => `203.0.113.${attempt}`);
  assert.deepEqual(statuses, [401, 401, 401, 401, 401, 401, 401, 401, 429, 429]);
});

test("with one proxy, only the entry the proxy added counts: forged entries before it do not help", async () => {
  const statuses = await failedLogins(behindOne, 10, (attempt) => `203.0.113.${attempt}, 198.51.100.7`);
  assert.deepEqual(statuses, [401, 401, 401, 401, 401, 401, 401, 401, 429, 429]);
});

test("with one proxy, callers the proxy reports as different addresses are counted separately", async () => {
  const email = ghostEmail();
  for (let attempt = 1; attempt <= 8; attempt += 1) {
    await behindOne.anonymousCall("POST", "/auth/login", { email, password: "wrong password!!" }, { headers: { "X-Forwarded-For": "198.51.100.7" } });
  }
  const blocked = await behindOne.anonymousCall("POST", "/auth/login", { email, password: "wrong password!!" }, { headers: { "X-Forwarded-For": "198.51.100.7" } });
  assert.equal(blocked.status, 429);
  const someoneElse = await behindOne.anonymousCall("POST", "/auth/login", { email, password: "wrong password!!" }, { headers: { "X-Forwarded-For": "198.51.100.8" } });
  assert.equal(someoneElse.status, 401, "another address has its own count");
});

test("the count is too high when it is wrong: TRUST_PROXY=1 without a proxy believes a forged header (why the setting must match the host)", async () => {
  const statuses = await failedLogins(behindOne, 10, (attempt) => `203.0.113.${attempt}`);
  assert.ok(!statuses.includes(429), "every attempt looked like a new caller");
});

test("the same-origin check uses the Host header and ignores X-Forwarded-Host, with or without a proxy", async () => {
  for (const server of [direct, behindOne]) {
    const forged = await server.anonymousCall(
      "POST",
      "/auth/login",
      { email: ghostEmail(), password: TEST_PASSWORD },
      { headers: { Origin: "https://evil.example", "X-Forwarded-Host": "evil.example", "X-Forwarded-Proto": "https" } },
    );
    assert.equal(forged.status, 403);
    assert.equal(forged.body.error.code, "forbidden");
  }
});
