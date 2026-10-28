// Runs against a real MongoDB server started for this file (see dbHarness.js).

import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";

import { startTestDatabase, stopTestDatabase, emptyAllCollections } from "./dbHarness.js";
import { Settlement } from "../src/db/settlementModel.js";
import { createGroup } from "../src/db/groupRepository.js";
import {
  recordSettlement,
  listSettlements,
  voidSettlement,
  MAX_SETTLEMENTS_PER_LIST,
} from "../src/db/settlementRepository.js";
import { AppError, ErrorCode } from "../src/errors.js";

const HEX_ID = /^[0-9a-f]{24}$/;
const MISSING_ID = "0123456789abcdef01234567";

let server;

before(async () => {
  server = await startTestDatabase();
}, { timeout: 600000 });

afterEach(async () => {
  await emptyAllCollections();
});

after(async () => {
  await stopTestDatabase(server);
});

async function assertRejectsWith(promise, code, messagePattern) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof AppError, `expected an AppError, got ${error}`);
    assert.equal(error.code, code);
    assert.match(error.message, messagePattern);
    return true;
  });
}

async function makeGroup(name = "Trip") {
  const group = await createGroup(name, ["Asha", "Bela", "Chirag"]);
  const [asha, bela, chirag] = group.members.map((member) => member.id);
  return { group, asha, bela, chirag };
}

test("recordSettlement stores a payment and returns a plain object", async () => {
  const { group, asha, bela } = await makeGroup();
  const settlement = await recordSettlement(group.id, { fromMemberId: bela, toMemberId: asha, amountPaise: 2500 });

  assert.match(settlement.id, HEX_ID);
  assert.equal(settlement.groupId, group.id);
  assert.equal(settlement.fromMemberId, bela);
  assert.equal(settlement.toMemberId, asha);
  assert.equal(settlement.amountPaise, 2500);
  assert.equal(settlement.voided, false);
  assert.equal(settlement.voidedAt, null);
  assert.ok(settlement.createdAt instanceof Date);
  assert.equal(Object.getPrototypeOf(settlement), Object.prototype);
  assert.deepEqual(
    Object.keys(settlement).sort(),
    ["amountPaise", "createdAt", "fromMemberId", "groupId", "id", "toMemberId", "updatedAt", "voided", "voidedAt"]
  );
});

test("recordSettlement ignores unknown fields", async () => {
  const { group, asha, bela } = await makeGroup();
  const settlement = await recordSettlement(group.id, {
    fromMemberId: bela, toMemberId: asha, amountPaise: 100, voidedAt: new Date(), note: "x",
  });
  assert.equal(settlement.voided, false);
  assert.equal("note" in settlement, false);
});

test("recordSettlement checks the group id and that the group exists", async () => {
  const { asha, bela } = await makeGroup();
  const input = { fromMemberId: bela, toMemberId: asha, amountPaise: 100 };
  await assertRejectsWith(recordSettlement("nope", input), ErrorCode.INVALID_INPUT, /group id/);
  await assertRejectsWith(recordSettlement(MISSING_ID, input), ErrorCode.NOT_FOUND, /no group with id/);
});

test("recordSettlement rejects input that is not an object", async () => {
  const { group } = await makeGroup();
  for (const bad of [null, undefined, 5, "x"]) {
    await assertRejectsWith(recordSettlement(group.id, bad), ErrorCode.INVALID_INPUT, /settlement must be an object/);
  }
});

test("recordSettlement rejects members that are missing or not in this group", async () => {
  const { group, asha, bela } = await makeGroup();
  const other = await makeGroup("Other");
  for (const bad of [undefined, null, "", "ghost", other.asha]) {
    await assertRejectsWith(
      recordSettlement(group.id, { fromMemberId: bad, toMemberId: asha, amountPaise: 100 }),
      ErrorCode.INVALID_INPUT,
      /paying member/
    );
    await assertRejectsWith(
      recordSettlement(group.id, { fromMemberId: bela, toMemberId: bad, amountPaise: 100 }),
      ErrorCode.INVALID_INPUT,
      /receiving member/
    );
  }
});

test("recordSettlement rejects a member settling with themselves", async () => {
  const { group, asha } = await makeGroup();
  await assertRejectsWith(
    recordSettlement(group.id, { fromMemberId: asha, toMemberId: asha, amountPaise: 100 }),
    ErrorCode.INVALID_INPUT,
    /cannot settle with themselves/
  );
});

test("recordSettlement rejects amounts that are zero, negative, fractional, unsafe or not numbers", async () => {
  const { group, asha, bela } = await makeGroup();
  const make = (amountPaise) => ({ fromMemberId: bela, toMemberId: asha, amountPaise });
  await assertRejectsWith(recordSettlement(group.id, make(0)), ErrorCode.INVALID_INPUT, /greater than zero/);
  for (const amount of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, "100", null, undefined]) {
    await assertRejectsWith(recordSettlement(group.id, make(amount)), ErrorCode.INVALID_INPUT, /amount must/);
  }
  const largest = await recordSettlement(group.id, make(Number.MAX_SAFE_INTEGER));
  assert.equal(largest.amountPaise, Number.MAX_SAFE_INTEGER);
});

test("a rejected recordSettlement stores nothing", async () => {
  const { group, asha } = await makeGroup();
  await assertRejectsWith(
    recordSettlement(group.id, { fromMemberId: asha, toMemberId: asha, amountPaise: 100 }),
    ErrorCode.INVALID_INPUT,
    /themselves/
  );
  assert.equal(await Settlement.countDocuments(), 0);
});

test("listSettlements returns a group's settlements newest first", async () => {
  const { group, asha, bela, chirag } = await makeGroup();
  const first = await recordSettlement(group.id, { fromMemberId: bela, toMemberId: asha, amountPaise: 100 });
  const second = await recordSettlement(group.id, { fromMemberId: chirag, toMemberId: asha, amountPaise: 200 });
  const third = await recordSettlement(group.id, { fromMemberId: chirag, toMemberId: bela, amountPaise: 300 });
  assert.deepEqual((await listSettlements(group.id)).map((item) => item.id), [third.id, second.id, first.id]);
});

test("listSettlements is scoped to the group and leaves out voided ones unless asked", async () => {
  const one = await makeGroup("one");
  const two = await makeGroup("two");
  const keep = await recordSettlement(one.group.id, { fromMemberId: one.bela, toMemberId: one.asha, amountPaise: 100 });
  const drop = await recordSettlement(one.group.id, { fromMemberId: one.chirag, toMemberId: one.asha, amountPaise: 200 });
  await recordSettlement(two.group.id, { fromMemberId: two.bela, toMemberId: two.asha, amountPaise: 300 });
  await voidSettlement(drop.id);

  assert.deepEqual((await listSettlements(one.group.id)).map((item) => item.id), [keep.id]);
  const all = await listSettlements(one.group.id, { includeVoided: true });
  assert.deepEqual(all.map((item) => item.id), [drop.id, keep.id]);
  assert.equal(all[0].voided, true);
  assert.equal((await listSettlements(two.group.id)).length, 1);
});

test("listSettlements checks the group and the limit", async () => {
  const { group, asha, bela } = await makeGroup();
  await assertRejectsWith(listSettlements("nope"), ErrorCode.INVALID_INPUT, /group id/);
  await assertRejectsWith(listSettlements(MISSING_ID), ErrorCode.NOT_FOUND, /no group/);
  for (const limit of [0, -1, 1.5, MAX_SETTLEMENTS_PER_LIST + 1, "5", null]) {
    await assertRejectsWith(listSettlements(group.id, { limit }), ErrorCode.INVALID_INPUT, /limit must be a whole number from 1 to 200/);
  }
  for (let number = 1; number <= 3; number++) {
    await recordSettlement(group.id, { fromMemberId: bela, toMemberId: asha, amountPaise: number });
  }
  assert.equal((await listSettlements(group.id, { limit: 2 })).length, 2);
});

test("voidSettlement marks the settlement voided and keeps it readable", async () => {
  const { group, asha, bela } = await makeGroup();
  const recorded = await recordSettlement(group.id, { fromMemberId: bela, toMemberId: asha, amountPaise: 700 });
  const voided = await voidSettlement(recorded.id);
  assert.equal(voided.voided, true);
  assert.ok(voided.voidedAt instanceof Date);
  assert.equal(voided.amountPaise, 700);
  assert.equal(voided.id, recorded.id);
});

test("voidSettlement: unknown, malformed and already-voided ids", async () => {
  const { group, asha, bela } = await makeGroup();
  const recorded = await recordSettlement(group.id, { fromMemberId: bela, toMemberId: asha, amountPaise: 100 });
  await assertRejectsWith(voidSettlement(MISSING_ID), ErrorCode.NOT_FOUND, /no settlement with id/);
  for (const bad of ["abc", "", undefined, null, 42]) {
    await assertRejectsWith(voidSettlement(bad), ErrorCode.INVALID_INPUT, /settlement id must be a 24-character hex string/);
  }
  await voidSettlement(recorded.id);
  await assertRejectsWith(voidSettlement(recorded.id), ErrorCode.CONFLICT, /already been voided/);
});

test("ten simultaneous voids of one settlement: exactly one succeeds", async () => {
  const { group, asha, bela } = await makeGroup();
  const recorded = await recordSettlement(group.id, { fromMemberId: bela, toMemberId: asha, amountPaise: 100 });
  const attempts = [];
  for (let number = 0; number < 10; number++) {
    attempts.push(voidSettlement(recorded.id));
  }
  const results = await Promise.allSettled(attempts);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  for (const result of results.filter((item) => item.status === "rejected")) {
    assert.equal(result.reason.code, ErrorCode.CONFLICT);
  }
});

test("the settlements collection has the index used for listing a group's settlements", async () => {
  const indexes = await Settlement.collection.indexes();
  assert.ok(indexes.some((index) => JSON.stringify(index.key) === JSON.stringify({ groupId: 1, createdAt: -1 })));
});
