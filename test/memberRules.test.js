// The pure rules about who is in a group: no database needed.

import { test } from "node:test";
import assert from "node:assert/strict";

import { assertNobodyHasLeft, isLeader, memberOfUser } from "../src/memberRules.js";
import { AppError, ErrorCode } from "../src/errors.js";

const ASHA_USER = "aaaaaaaaaaaaaaaaaaaaaaaa";
const BELA_USER = "bbbbbbbbbbbbbbbbbbbbbbbb";

function member(id, name, userId = null, left = false) {
  return { id, name, userId, left, leftAt: left ? new Date() : null, hidden: false };
}

const group = {
  id: "g1",
  name: "Goa",
  createdBy: ASHA_USER,
  members: [member("m1", "Asha", ASHA_USER), member("m2", "Bela", BELA_USER, true), member("m3", "Dev"), member("m4", "Esha", null, true)],
};

// ---------- memberOfUser ----------

test("memberOfUser finds the member linked to an account, left or not", () => {
  assert.equal(memberOfUser(group, ASHA_USER).name, "Asha");
  assert.equal(memberOfUser(group, BELA_USER).name, "Bela", "a member who left is still the account's member");
});

test("memberOfUser is null for an unknown account", () => {
  assert.equal(memberOfUser(group, "cccccccccccccccccccccccc"), null);
});

test("anything that is not an account id is nobody's member, even though members without accounts have userId null", () => {
  for (const notAnId of [null, undefined, 0, 7, {}, [], true]) {
    assert.equal(memberOfUser(group, notAnId), null, String(notAnId));
  }
});

// ---------- isLeader ----------

test("isLeader is true only for the account that created the group", () => {
  assert.equal(isLeader(group, ASHA_USER), true);
  assert.equal(isLeader(group, BELA_USER), false);
  assert.equal(isLeader(group, "cccccccccccccccccccccccc"), false);
});

test("nobody leads a group that was created without an account, and null or undefined never match", () => {
  const orphan = { ...group, createdBy: null };
  assert.equal(isLeader(orphan, ASHA_USER), false);
  assert.equal(isLeader(orphan, null), false, "null is not 'the creator' of a group whose creator is null");
  assert.equal(isLeader(group, undefined), false);
});

// ---------- assertNobodyHasLeft ----------

test("assertNobodyHasLeft accepts records that name only people who are in the group", () => {
  assert.doesNotThrow(() => assertNobodyHasLeft(group, ["m1", "m3"]));
  assert.doesNotThrow(() => assertNobodyHasLeft(group, []));
});

test("assertNobodyHasLeft ignores ids that are not in the group (other checks deal with those)", () => {
  assert.doesNotThrow(() => assertNobodyHasLeft(group, ["m1", "nobody"]));
});

test("assertNobodyHasLeft refuses a record that names someone who left, with a conflict naming them", () => {
  assert.throws(
    () => assertNobodyHasLeft(group, ["m1", "m2"]),
    (error) => {
      assert.ok(error instanceof AppError);
      assert.equal(error.code, ErrorCode.CONFLICT);
      assert.match(error.message, /"Bela" left the group/);
      assert.match(error.message, /add them back first/);
      assert.doesNotMatch(error.message, /Asha|Dev/, "people who are in the group are not named");
      return true;
    }
  );
});

test("assertNobodyHasLeft names everybody who left, once each, even when an id is repeated", () => {
  assert.throws(
    () => assertNobodyHasLeft(group, ["m2", "m4", "m2"]),
    (error) => {
      assert.match(error.message, /"Bela", "Esha" left the group/);
      assert.equal(error.message.split('"Bela"').length - 1, 1);
      return true;
    }
  );
});
