// The limit on how often one user may ask for suggestions. A fake clock stands in for time.

import { test } from "node:test";
import assert from "node:assert/strict";

import { createRequestLimiter, MAX_REQUESTS, WINDOW_MS } from "../src/ai/requestLimiter.js";

function clock(start = 0) {
  let time = start;
  return { now: () => time, set: (value) => (time = value), advance: (ms) => (time += ms) };
}

test("the defaults are 20 requests per minute", () => {
  assert.equal(MAX_REQUESTS, 20);
  assert.equal(WINDOW_MS, 60000);
});

test("requests up to the maximum are allowed, the next one is refused with the time to wait", () => {
  const time = clock();
  const limiter = createRequestLimiter({ max: 3, windowMs: 1000, now: time.now });

  assert.equal(limiter.take("asha"), 0);
  time.advance(100);
  assert.equal(limiter.take("asha"), 0);
  time.advance(100);
  assert.equal(limiter.take("asha"), 0);
  time.advance(100); // t = 300; the oldest request (t = 0) leaves the window at t = 1000
  assert.equal(limiter.take("asha"), 700);
});

test("the wait counts down as time passes, and a request is allowed again when the oldest leaves the window", () => {
  const time = clock();
  const limiter = createRequestLimiter({ max: 2, windowMs: 1000, now: time.now });
  limiter.take("asha"); // t = 0
  time.advance(400);
  limiter.take("asha"); // t = 400
  time.advance(100);
  assert.equal(limiter.take("asha"), 500); // t = 500
  time.advance(499);
  assert.equal(limiter.take("asha"), 1); // t = 999: one millisecond short
  time.advance(1);
  assert.equal(limiter.take("asha"), 0); // t = 1000: the request of t = 0 is exactly one window old and no longer counts
});

test("once the oldest request has left the window, the new request is counted like any other and the waits that follow are right", () => {
  const time = clock();
  const limiter = createRequestLimiter({ max: 2, windowMs: 1000, now: time.now });
  const takeAt = (t) => {
    time.set(t);
    return limiter.take("asha");
  };
  assert.equal(takeAt(0), 0);
  assert.equal(takeAt(400), 0);
  assert.equal(takeAt(1000), 0); // the request of t = 0 is exactly one window old: gone; this one is recorded
  assert.equal(takeAt(1100), 300); // inside the window now: 400 and 1000; the oldest leaves at t = 1400
  assert.equal(takeAt(1400), 0);
  assert.equal(takeAt(1500), 500); // 1000 and 1400; the oldest leaves at t = 2000
});

test("refused requests are not counted, so refusing does not lengthen the wait", () => {
  const time = clock();
  const limiter = createRequestLimiter({ max: 1, windowMs: 1000, now: time.now });
  limiter.take("asha");
  for (let attempt = 0; attempt < 50; attempt += 1) {
    assert.equal(limiter.take("asha"), 1000);
  }
  time.advance(1000);
  assert.equal(limiter.take("asha"), 0);
});

test("each user has their own count", () => {
  const limiter = createRequestLimiter({ max: 1, windowMs: 1000, now: clock().now });
  assert.equal(limiter.take("asha"), 0);
  assert.equal(limiter.take("bela"), 0);
  assert.ok(limiter.take("asha") > 0);
  assert.ok(limiter.take("bela") > 0);
});

test("a flood of different users does not make the limiter remember all of them", () => {
  const limiter = createRequestLimiter({ max: 1, windowMs: 1000, maxKeys: 3, now: clock().now });
  limiter.take("first");
  assert.ok(limiter.take("first") > 0, "the first user is at their limit");
  for (let user = 0; user < 10; user += 1) {
    limiter.take(`flood-${user}`);
  }
  assert.equal(limiter.take("first"), 0, "the longest-remembered user was forgotten to make room");
});

test("users whose requests have all left the window are forgotten first when making room", () => {
  const time = clock();
  const limiter = createRequestLimiter({ max: 1, windowMs: 1000, maxKeys: 2, now: time.now });
  limiter.take("recent");
  time.advance(2000); // "recent" has left the window
  limiter.take("a");
  limiter.take("b");
  limiter.take("c"); // over the limit of 2 keys: makes room
  assert.ok(limiter.take("c") > 0, "the newest users are still remembered");
  assert.ok(limiter.take("b") > 0);
});
