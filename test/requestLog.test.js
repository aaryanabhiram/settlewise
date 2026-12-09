// The request log: what one line contains, and what it must never contain.

import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";

import { createRequestLog } from "../src/api/requestLog.js";

// Runs one fake request through the log and returns the lines written.
function logged({ method = "GET", originalUrl = "/groups", statusCode = 200, headers = {}, ip, includeAddress }) {
  const lines = [];
  const log = createRequestLog((line) => lines.push(line), { includeAddress });
  const req = { method, originalUrl, headers, ip };
  const res = new EventEmitter();
  res.statusCode = statusCode;
  let continued = false;
  log(req, res, () => {
    continued = true;
  });
  assert.equal(continued, true, "the request goes on");
  assert.deepEqual(lines, [], "nothing is written before the response is finished");
  res.emit("finish");
  return lines;
}

test("one line per request: method, path, status and the time taken", () => {
  const [line, ...rest] = logged({ method: "POST", originalUrl: "/groups/abc/expenses", statusCode: 201 });
  assert.equal(rest.length, 0);
  assert.match(line, /^POST \/groups\/abc\/expenses 201 \d+ms$/);
});

test("the query string is never written", () => {
  const [line] = logged({ originalUrl: "/groups/abc/expenses?limit=5&token=hunter2" });
  assert.equal(line.split(" ")[1], "/groups/abc/expenses");
  assert.ok(!line.includes("hunter2") && !line.includes("?"));
});

test("cookies, headers and addresses are never written", () => {
  const [line] = logged({ headers: { cookie: "settlewise_session=topsecret", authorization: "Bearer topsecret", "x-forwarded-for": "198.51.100.9" } });
  assert.ok(!/topsecret|198\.51|cookie|authorization/i.test(line), line);
});

test("the caller's address is written only when asked for, and it is the one Express worked out", () => {
  const request = { ip: "198.51.100.7", headers: { "x-forwarded-for": "6.6.6.6, 198.51.100.7" } };
  assert.ok(!logged({ ...request }).join("").includes("198.51"), "off by default");
  assert.ok(!logged({ ...request, includeAddress: false }).join("").includes("198.51"));
  const [line] = logged({ ...request, includeAddress: true });
  assert.match(line, /^GET \/groups 200 \d+ms from 198\.51\.100\.7$/);
  assert.ok(!line.includes("6.6.6.6"), "never the header's raw text");
  assert.match(logged({ includeAddress: true })[0], / from unknown$/, "an address that is not known");
});

test("a very long path is cut", () => {
  const [line] = logged({ originalUrl: `/${"a".repeat(5000)}` });
  assert.ok(line.length < 300, `${line.length} characters`);
});

test("a successful /health check is not logged, but a failed one is", () => {
  assert.deepEqual(logged({ originalUrl: "/health", statusCode: 200 }), []);
  assert.deepEqual(logged({ originalUrl: "/health?x=1", statusCode: 200 }), []);
  assert.equal(logged({ originalUrl: "/health", statusCode: 503 }).length, 1);
  assert.equal(logged({ originalUrl: "/healthy", statusCode: 200 }).length, 1);
});

test("the time is the real time between the request and the end of the response, in milliseconds", async () => {
  const lines = [];
  const log = createRequestLog((line) => lines.push(line));
  const res = new EventEmitter();
  res.statusCode = 200;
  log({ method: "GET", originalUrl: "/groups", headers: {} }, res, () => {});
  await new Promise((resolve) => setTimeout(resolve, 80));
  res.emit("finish");
  const milliseconds = Number(/ (\d+)ms$/.exec(lines[0])[1]);
  assert.ok(milliseconds >= 70 && milliseconds < 1000, lines[0]);
});
