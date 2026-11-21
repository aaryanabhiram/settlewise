// The error handler on its own, with a stand-in for the response object.
// (The same behaviour is also tested through real HTTP in apiErrors.test.js.)

import { test } from "node:test";
import assert from "node:assert/strict";

import { handleError, handleUnknownRoute, ApiErrorCode } from "../src/api/errorHandling.js";
import { AppError, ErrorCode } from "../src/errors.js";

// Records what the handler does: res.status(...).json(...), and next(...).
function fakeResponse({ headersSent = false } = {}) {
  const sent = { status: null, body: null };
  const res = {
    headersSent,
    status(code) {
      sent.status = code;
      return res;
    },
    json(body) {
      sent.body = body;
      return res;
    },
  };
  return { res, sent };
}

function run(error, options) {
  const { res, sent } = fakeResponse(options);
  const nextCalls = [];
  handleError(error, {}, res, (value) => nextCalls.push(value));
  return { sent, nextCalls };
}

async function withSilencedErrorLog(action) {
  const original = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args);
  try {
    await action();
  } finally {
    console.error = original;
  }
  return logged;
}

test("each AppError code gets its HTTP status and the standard body", () => {
  const cases = [
    [ErrorCode.INVALID_INPUT, 400],
    [ErrorCode.UNAUTHENTICATED, 401],
    [ErrorCode.FORBIDDEN, 403],
    [ErrorCode.NOT_FOUND, 404],
    [ErrorCode.CONFLICT, 409],
    [ErrorCode.RATE_LIMITED, 429],
  ];
  for (const [code, status] of cases) {
    const { sent, nextCalls } = run(new AppError(code, "some message"));
    assert.equal(sent.status, status);
    assert.deepEqual(sent.body, { error: { code, message: "some message" } });
    assert.deepEqual(nextCalls, []);
  }
});

test("an AppError with a code the handler does not know is treated as an internal error", async () => {
  const logged = await withSilencedErrorLog(async () => {
    const { sent } = run(new AppError("something_new", "do not show this"));
    assert.equal(sent.status, 500);
    assert.deepEqual(sent.body, { error: { code: ApiErrorCode.INTERNAL_ERROR, message: "internal server error" } });
  });
  assert.equal(logged.length, 1, "and it is logged");
});

test("an ordinary Error is a generic 500 that does not reveal its message, and is logged", async () => {
  const error = new Error("secret detail");
  const logged = await withSilencedErrorLog(async () => {
    const { sent } = run(error);
    assert.equal(sent.status, 500);
    assert.equal(JSON.stringify(sent.body).includes("secret"), false);
  });
  assert.deepEqual(logged, [[error]]);
});

test("errors from reading the request: bad JSON is 400, too large is 413, wrong type is 415", () => {
  const parseError = Object.assign(new SyntaxError("Unexpected token } in JSON"), { status: 400, type: "entity.parse.failed" });
  const parsed = run(parseError).sent;
  assert.equal(parsed.status, 400);
  assert.deepEqual(parsed.body, { error: { code: "invalid_input", message: "request body is not valid JSON" } });

  assert.equal(run(Object.assign(new Error("x"), { status: 413 })).sent.body.error.code, ApiErrorCode.PAYLOAD_TOO_LARGE);
  assert.equal(run(Object.assign(new Error("x"), { status: 413 })).sent.status, 413);
  assert.equal(run(Object.assign(new Error("x"), { status: 415 })).sent.body.error.code, ApiErrorCode.UNSUPPORTED_MEDIA_TYPE);
  assert.equal(run(Object.assign(new Error("x"), { status: 415 })).sent.status, 415);

  const other = run(Object.assign(new Error("aborted"), { status: 400, type: "request.aborted" })).sent;
  assert.equal(other.status, 400);
  assert.equal(other.body.error.code, "invalid_input");
  assert.equal(other.body.error.message, "the request could not be read");
});

test("a status outside 400-499 on an error is not trusted: it is a 500", async () => {
  await withSilencedErrorLog(async () => {
    for (const status of [200, 302, 399, 500, 503, "404", 404.5, undefined]) {
      const { sent } = run(Object.assign(new Error("x"), { status }));
      assert.equal(sent.status, 500, `status ${String(status)}`);
    }
  });
});

test("if the response has already started, the handler hands the error on instead of replying", () => {
  const error = new Error("late failure");
  const { sent, nextCalls } = run(error, { headersSent: true });
  assert.equal(sent.status, null);
  assert.equal(sent.body, null);
  assert.deepEqual(nextCalls, [error]);
});

test("handleUnknownRoute answers 404 not_found and names the method and path", () => {
  const { res, sent } = fakeResponse();
  handleUnknownRoute({ method: "PATCH", path: "/things/1" }, res);
  assert.equal(sent.status, 404);
  assert.deepEqual(sent.body, { error: { code: "not_found", message: "there is no route for PATCH /things/1" } });
});
