import { test } from "node:test";
import assert from "node:assert/strict";

import { createLoginLimiter, MAX_FAILED_ATTEMPTS, WINDOW_MS } from "../src/auth/loginLimiter.js";

// A clock the test moves by hand.
function fakeClock(start = 1_000_000) {
  let time = start;
  return { now: () => time, advance: (ms) => (time += ms) };
}

test("the defaults are 8 failures in 15 minutes", () => {
  assert.equal(MAX_FAILED_ATTEMPTS, 8);
  assert.equal(WINDOW_MS, 15 * 60 * 1000);
});

test("nobody is blocked before they fail, or while they have failed fewer times than the limit", () => {
  const limiter = createLoginLimiter({ maxFailures: 3 });
  assert.equal(limiter.waitMs("a|1"), 0);
  limiter.recordFailure("a|1");
  limiter.recordFailure("a|1");
  assert.equal(limiter.waitMs("a|1"), 0);
});

test("after the limit is reached the key is blocked, and told how long to wait", () => {
  const clock = fakeClock();
  const limiter = createLoginLimiter({ maxFailures: 3, windowMs: 60_000, now: clock.now });
  limiter.recordFailure("a|1");
  clock.advance(10_000);
  limiter.recordFailure("a|1");
  clock.advance(10_000);
  limiter.recordFailure("a|1");

  // the oldest failure (20 s ago) leaves the window in 40 s
  assert.equal(limiter.waitMs("a|1"), 40_000);
  clock.advance(15_000);
  assert.equal(limiter.waitMs("a|1"), 25_000);
});

test("the block ends when the oldest failure leaves the window", () => {
  const clock = fakeClock();
  const limiter = createLoginLimiter({ maxFailures: 2, windowMs: 60_000, now: clock.now });
  limiter.recordFailure("a|1");
  clock.advance(30_000);
  limiter.recordFailure("a|1");
  assert.ok(limiter.waitMs("a|1") > 0);

  clock.advance(30_001); // the first failure is now 60.001 s old
  assert.equal(limiter.waitMs("a|1"), 0);
});

test("a failure exactly one window old no longer counts", () => {
  const clock = fakeClock();
  const limiter = createLoginLimiter({ maxFailures: 1, windowMs: 60_000, now: clock.now });
  limiter.recordFailure("a|1");
  clock.advance(59_999);
  assert.equal(limiter.waitMs("a|1"), 1);
  clock.advance(1);
  assert.equal(limiter.waitMs("a|1"), 0);
});

test("keys are independent: another email, or the same email from another address, is not blocked", () => {
  const limiter = createLoginLimiter({ maxFailures: 2 });
  limiter.recordFailure("a@x.com|1.1.1.1");
  limiter.recordFailure("a@x.com|1.1.1.1");
  assert.ok(limiter.waitMs("a@x.com|1.1.1.1") > 0);
  assert.equal(limiter.waitMs("b@x.com|1.1.1.1"), 0);
  assert.equal(limiter.waitMs("a@x.com|2.2.2.2"), 0);
});

test("a success wipes the failures of that key only", () => {
  const limiter = createLoginLimiter({ maxFailures: 2 });
  limiter.recordFailure("a|1");
  limiter.recordFailure("b|1");
  limiter.recordSuccess("a|1");
  limiter.recordFailure("a|1");
  limiter.recordFailure("b|1");
  assert.equal(limiter.waitMs("a|1"), 0, "a started again from zero");
  assert.ok(limiter.waitMs("b|1") > 0, "b was not wiped");
});

test("keys whose failures have all expired are forgotten", () => {
  const clock = fakeClock();
  const limiter = createLoginLimiter({ windowMs: 1000, now: clock.now });
  limiter.recordFailure("a|1");
  assert.equal(limiter.size(), 1);
  clock.advance(1001);
  assert.equal(limiter.waitMs("a|1"), 0);
  assert.equal(limiter.size(), 0);
});

test("a flood of different keys cannot make the limiter remember more than its limit", () => {
  const limiter = createLoginLimiter({ maxKeys: 5 });
  for (let number = 0; number < 50; number++) {
    limiter.recordFailure(`user${number}|1`);
  }
  assert.ok(limiter.size() <= 5, `remembering ${limiter.size()} keys`);
  // the most recent keys are the ones kept
  limiter.recordFailure("latest|1");
  assert.ok(limiter.size() <= 5);
});

test("when making room, keys that have expired go first", () => {
  const clock = fakeClock();
  const limiter = createLoginLimiter({ maxKeys: 3, windowMs: 1000, now: clock.now });
  limiter.recordFailure("old1|1");
  limiter.recordFailure("old2|1");
  clock.advance(2000);
  limiter.recordFailure("new1|1");
  limiter.recordFailure("new2|1"); // four keys now: the two expired ones are dropped, not new1
  assert.equal(limiter.size(), 2);
});
