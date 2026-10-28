import { test } from "node:test";
import assert from "node:assert/strict";

import { checkId } from "../src/db/ids.js";
import { AppError, ErrorCode } from "../src/errors.js";

test("checkId accepts 24 hexadecimal characters in either case", () => {
  for (const id of ["0123456789abcdef01234567", "0123456789ABCDEF01234567", "aaaaaaaaaaaaaaaaaaaaaaaa"]) {
    assert.doesNotThrow(() => checkId(id, "thing id"));
  }
});

test("checkId rejects everything else and names the thing in the message", () => {
  const bad = ["", "abc", "123456789012", "0123456789abcdef0123456", "0123456789abcdef012345678", "g123456789abcdef01234567", " 0123456789abcdef01234567", "0123456789abcdef01234567\n", undefined, null, 42, {}, [], Buffer.alloc(12)];
  for (const id of bad) {
    assert.throws(() => checkId(id, "thing id"), (error) => {
      assert.ok(error instanceof AppError);
      assert.equal(error.code, ErrorCode.INVALID_INPUT);
      assert.equal(error.message, "thing id must be a 24-character hex string");
      return true;
    });
  }
});
