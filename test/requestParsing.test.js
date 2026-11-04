import { test } from "node:test";
import assert from "node:assert/strict";

import { bodyOf, limitFrom, includeVoidedFrom } from "../src/api/requestParsing.js";
import { AppError, ErrorCode } from "../src/errors.js";

function assertInvalid(action, messagePattern) {
  assert.throws(action, (error) => {
    assert.ok(error instanceof AppError);
    assert.equal(error.code, ErrorCode.INVALID_INPUT);
    assert.match(error.message, messagePattern);
    return true;
  });
}

test("bodyOf returns a JSON object body as it is", () => {
  const body = { name: "x" };
  assert.equal(bodyOf({ body }), body);
  assert.deepEqual(bodyOf({ body: {} }), {});
});

test("bodyOf refuses a missing body and bodies that are not objects", () => {
  for (const body of [undefined, null, [], [1, 2], "text", 5, true]) {
    assertInvalid(() => bodyOf({ body }), /request body must be a JSON object/);
  }
});

test("limitFrom reads a whole number, and returns undefined when absent", () => {
  assert.equal(limitFrom({}), undefined);
  assert.equal(limitFrom({ limit: "20" }), 20);
  assert.equal(limitFrom({ limit: "0" }), 0); // the repository decides that 0 is out of range
  assert.equal(limitFrom({ limit: "007" }), 7);
});

test("limitFrom refuses anything that is not a short run of digits", () => {
  for (const limit of ["", "abc", "-1", "1.5", "1e3", " 5", "5 ", "1234567", ["1", "2"], { a: "1" }, 5]) {
    assertInvalid(() => limitFrom({ limit }), /limit must be a whole number/);
  }
});

test("includeVoidedFrom accepts only true and false, and defaults to false", () => {
  assert.equal(includeVoidedFrom({}), false);
  assert.equal(includeVoidedFrom({ includeVoided: "false" }), false);
  assert.equal(includeVoidedFrom({ includeVoided: "true" }), true);
  for (const includeVoided of ["", "TRUE", "1", "yes", ["true"], true]) {
    assertInvalid(() => includeVoidedFrom({ includeVoided }), /includeVoided must be true or false/);
  }
});
