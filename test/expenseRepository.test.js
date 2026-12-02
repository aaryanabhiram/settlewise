// Runs against a real MongoDB server started for this file (see dbHarness.js).

import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";

import { startTestDatabase, stopTestDatabase, emptyAllCollections } from "./dbHarness.js";
import { Expense } from "../src/db/expenseModel.js";
import { createGroup } from "../src/db/groupRepository.js";
import {
  createExpense,
  getExpense,
  listExpenses,
  updateExpense,
  voidExpense,
  MAX_EDITS_PER_EXPENSE,
  MAX_EXPENSES_PER_LIST,
} from "../src/db/expenseRepository.js";
import { AppError, ErrorCode } from "../src/errors.js";
import { MAX_DESCRIPTION_LENGTH } from "../src/names.js";

const HEX_ID = /^[0-9a-f]{24}$/;
const MISSING_ID = "0123456789abcdef01234567"; // well formed, never stored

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

// ---------- helpers ----------

async function assertRejectsWith(promise, code, messagePattern) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof AppError, `expected an AppError, got ${error}`);
    assert.equal(error.code, code);
    assert.match(error.message, messagePattern);
    return true;
  });
}

// A group with three members; returns the group and the three member ids.
async function makeGroup(name = "Trip") {
  const group = await createGroup(name, ["Asha", "Bela", "Chirag"]);
  const [asha, bela, chirag] = group.members.map((member) => member.id);
  return { group, asha, bela, chirag };
}

// A valid expense: `payer` pays `total`, split equally (by hand) between the listed members.
function expenseInput(payerId, memberIds, totalPaise, description = "Dinner") {
  const base = Math.floor(totalPaise / memberIds.length);
  const extra = totalPaise % memberIds.length;
  const shares = memberIds.map((memberId, index) => ({ memberId, amountPaise: index < extra ? base + 1 : base }));
  return { description, payerId, totalPaise, shares };
}

// ---------- createExpense ----------

test("createExpense stores the expense and returns a plain object at version 1", async () => {
  const { group, asha, bela, chirag } = await makeGroup();
  const expense = await createExpense(group.id, expenseInput(asha, [asha, bela, chirag], 9000, "Dinner"));

  assert.match(expense.id, HEX_ID);
  assert.equal(expense.groupId, group.id);
  assert.equal(expense.description, "Dinner");
  assert.equal(expense.payerId, asha);
  assert.equal(expense.totalPaise, 9000);
  assert.deepEqual(expense.shares, [
    { memberId: asha, amountPaise: 3000 },
    { memberId: bela, amountPaise: 3000 },
    { memberId: chirag, amountPaise: 3000 },
  ]);
  assert.equal(expense.version, 1);
  assert.equal(expense.voided, false);
  assert.equal(expense.voidedAt, null);
  assert.deepEqual(expense.history, []);
  assert.ok(expense.createdAt instanceof Date);
  assert.ok(expense.updatedAt instanceof Date);
});

test("createExpense returns plain objects, not Mongoose documents", async () => {
  const { group, asha, bela } = await makeGroup();
  const expense = await createExpense(group.id, expenseInput(asha, [asha, bela], 1000));
  assert.equal(Object.getPrototypeOf(expense), Object.prototype);
  assert.equal(Object.getPrototypeOf(expense.shares), Array.prototype);
  assert.equal(Object.getPrototypeOf(expense.shares[0]), Object.prototype);
  assert.deepEqual(Object.keys(expense.shares[0]).sort(), ["amountPaise", "memberId"]);
  assert.deepEqual(
    Object.keys(expense).sort(),
    ["category", "createdAt", "description", "groupId", "history", "id", "payerId", "shares", "totalPaise", "updatedAt", "version", "voided", "voidedAt"]
  );
});

test("what createExpense returns is what getExpense reads back", async () => {
  const { group, asha, bela } = await makeGroup();
  const created = await createExpense(group.id, expenseInput(asha, [asha, bela], 1001));
  assert.deepEqual(await getExpense(created.id), created);
});

test("createExpense trims the description and ignores unknown fields", async () => {
  const { group, asha, bela } = await makeGroup();
  const input = { ...expenseInput(asha, [asha, bela], 1000, "  Taxi  "), colour: "red", version: 99, voidedAt: new Date() };
  const expense = await createExpense(group.id, input);
  assert.equal(expense.description, "Taxi");
  assert.equal(expense.version, 1);
  assert.equal(expense.voided, false);
  assert.equal("colour" in expense, false);
});

test("a payer who is not a participant is allowed", async () => {
  const { group, asha, bela, chirag } = await makeGroup();
  const expense = await createExpense(group.id, expenseInput(asha, [bela, chirag], 5000));
  assert.equal(expense.payerId, asha);
  assert.equal(expense.shares.length, 2);
});

test("shares of 0 are allowed when the amounts still add up", async () => {
  const { group, asha, bela } = await makeGroup();
  const expense = await createExpense(group.id, {
    description: "Small",
    payerId: asha,
    totalPaise: 1,
    shares: [{ memberId: asha, amountPaise: 1 }, { memberId: bela, amountPaise: 0 }],
  });
  assert.equal(expense.totalPaise, 1);
});

test("createExpense checks the group id and that the group exists", async () => {
  const { asha, bela } = await makeGroup();
  const input = expenseInput(asha, [asha, bela], 1000);
  await assertRejectsWith(createExpense("nope", input), ErrorCode.INVALID_INPUT, /group id must be a 24-character hex string/);
  await assertRejectsWith(createExpense(MISSING_ID, input), ErrorCode.NOT_FOUND, /no group with id/);
});

test("createExpense rejects input that is not an object", async () => {
  const { group } = await makeGroup();
  for (const bad of [null, undefined, 5, "x"]) {
    await assertRejectsWith(createExpense(group.id, bad), ErrorCode.INVALID_INPUT, /expense must be an object/);
  }
});

test("createExpense rejects bad descriptions", async () => {
  const { group, asha, bela } = await makeGroup();
  const good = expenseInput(asha, [asha, bela], 1000);
  for (const bad of [undefined, null, 5, "", "   ", "a".repeat(MAX_DESCRIPTION_LENGTH + 1), "line\nbreak"]) {
    await assertRejectsWith(createExpense(group.id, { ...good, description: bad }), ErrorCode.INVALID_INPUT, /description/);
  }
  const longest = await createExpense(group.id, { ...good, description: "a".repeat(MAX_DESCRIPTION_LENGTH) });
  assert.equal(longest.description.length, MAX_DESCRIPTION_LENGTH);
});

test("createExpense rejects a payer who is missing or not a member of this group", async () => {
  const { group, asha, bela } = await makeGroup();
  const other = await makeGroup("Other group");
  const good = expenseInput(asha, [asha, bela], 1000);
  for (const payerId of [undefined, null, "", "ghost", other.asha]) {
    await assertRejectsWith(createExpense(group.id, { ...good, payerId }), ErrorCode.INVALID_INPUT, /is not a member of the group/);
  }
});

test("createExpense rejects a participant who is not a member of this group", async () => {
  const { group, asha } = await makeGroup();
  const other = await makeGroup("Other group");
  const input = {
    description: "x",
    payerId: asha,
    totalPaise: 100,
    shares: [{ memberId: asha, amountPaise: 50 }, { memberId: other.bela, amountPaise: 50 }],
  };
  await assertRejectsWith(createExpense(group.id, input), ErrorCode.INVALID_INPUT, /participant ".*" is not a member of the group/);
});

test("createExpense rejects totals that are zero, negative, fractional, unsafe or not numbers", async () => {
  const { group, asha } = await makeGroup();
  const shares = [{ memberId: asha, amountPaise: 0 }];
  await assertRejectsWith(
    createExpense(group.id, { description: "x", payerId: asha, totalPaise: 0, shares }),
    ErrorCode.INVALID_INPUT,
    /total must be greater than zero/
  );
  for (const totalPaise of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, "100", null, undefined]) {
    await assertRejectsWith(
      createExpense(group.id, { description: "x", payerId: asha, totalPaise, shares }),
      ErrorCode.INVALID_INPUT,
      /total must/
    );
  }
});

test("createExpense rejects shares that are wrong, duplicated or malformed", async () => {
  const { group, asha, bela } = await makeGroup();
  const make = (shares, totalPaise = 100) => ({ description: "x", payerId: asha, totalPaise, shares });

  await assertRejectsWith(
    createExpense(group.id, make([{ memberId: asha, amountPaise: 40 }, { memberId: bela, amountPaise: 59 }])),
    ErrorCode.INVALID_INPUT,
    /add up to 99 paise, but the total is 100/
  );
  await assertRejectsWith(
    createExpense(group.id, make([{ memberId: asha, amountPaise: 40 }, { memberId: bela, amountPaise: 61 }])),
    ErrorCode.INVALID_INPUT,
    /more than the total/
  );
  await assertRejectsWith(
    createExpense(group.id, make([{ memberId: asha, amountPaise: 50 }, { memberId: asha, amountPaise: 50 }])),
    ErrorCode.INVALID_INPUT,
    /duplicate member id/
  );
  await assertRejectsWith(
    createExpense(group.id, make([{ memberId: asha, amountPaise: -50 }, { memberId: bela, amountPaise: 150 }])),
    ErrorCode.INVALID_INPUT,
    /must not be negative/
  );
  for (const bad of [undefined, null, [], "x"]) {
    await assertRejectsWith(createExpense(group.id, make(bad)), ErrorCode.INVALID_INPUT, /share list must be a non-empty array/);
  }
});

test("a rejected createExpense stores nothing", async () => {
  const { group, asha, bela } = await makeGroup();
  await assertRejectsWith(
    createExpense(group.id, { description: "x", payerId: asha, totalPaise: 100, shares: [{ memberId: bela, amountPaise: 99 }] }),
    ErrorCode.INVALID_INPUT,
    /add up to/
  );
  assert.equal(await Expense.countDocuments(), 0);
});

test("the model itself refuses an expense that lacks a required field (second line of defence)", async () => {
  const { group, asha } = await makeGroup();
  const complete = {
    groupId: group.id,
    description: "x",
    payerId: asha,
    totalPaise: 100,
    shares: [{ memberId: asha, amountPaise: 100 }],
  };
  assert.ok(await Expense.create(complete), "the complete document is accepted");
  for (const field of ["groupId", "description", "payerId", "totalPaise"]) {
    const incomplete = { ...complete };
    delete incomplete[field];
    await assert.rejects(Expense.create(incomplete), new RegExp(`${field}.*required`, "i"), field);
  }
});

test("the expenses collection has the index used for listing a group's expenses", async () => {
  const indexes = await Expense.collection.indexes();
  const found = indexes.some((index) => JSON.stringify(index.key) === JSON.stringify({ groupId: 1, createdAt: -1 }));
  assert.ok(found, JSON.stringify(indexes.map((index) => index.key)));
});

// ---------- getExpense and listExpenses ----------

test("getExpense says not_found for a well-formed id that is not stored, invalid_input for a malformed one", async () => {
  await assertRejectsWith(getExpense(MISSING_ID), ErrorCode.NOT_FOUND, /no expense with id/);
  for (const bad of ["abc", "", "123456789012", undefined, null, 42, {}]) {
    await assertRejectsWith(getExpense(bad), ErrorCode.INVALID_INPUT, /expense id must be a 24-character hex string/);
  }
});

test("listExpenses returns a group's expenses newest first, without history", async () => {
  const { group, asha, bela } = await makeGroup();
  const first = await createExpense(group.id, expenseInput(asha, [asha, bela], 100, "one"));
  const second = await createExpense(group.id, expenseInput(asha, [asha, bela], 200, "two"));
  const third = await createExpense(group.id, expenseInput(asha, [asha, bela], 300, "three"));

  const listed = await listExpenses(group.id);
  assert.deepEqual(listed.map((expense) => expense.id), [third.id, second.id, first.id]);
  for (const expense of listed) {
    assert.equal("history" in expense, false);
  }
});

test("listExpenses only returns the expenses of the group asked for", async () => {
  const one = await makeGroup("one");
  const two = await makeGroup("two");
  await createExpense(one.group.id, expenseInput(one.asha, [one.asha, one.bela], 100));
  await createExpense(two.group.id, expenseInput(two.asha, [two.asha, two.bela], 100));
  assert.equal((await listExpenses(one.group.id)).length, 1);
  assert.equal((await listExpenses(two.group.id)).length, 1);
});

test("listExpenses leaves out voided expenses unless asked", async () => {
  const { group, asha, bela } = await makeGroup();
  const keep = await createExpense(group.id, expenseInput(asha, [asha, bela], 100, "keep"));
  const drop = await createExpense(group.id, expenseInput(asha, [asha, bela], 200, "drop"));
  await voidExpense(drop.id, 1);

  assert.deepEqual((await listExpenses(group.id)).map((expense) => expense.id), [keep.id]);
  const all = await listExpenses(group.id, { includeVoided: true });
  assert.deepEqual(all.map((expense) => expense.id), [drop.id, keep.id]);
  assert.equal(all[0].voided, true);
});

test("listExpenses checks the group and the limit", async () => {
  const { group, asha, bela } = await makeGroup();
  await assertRejectsWith(listExpenses("nope"), ErrorCode.INVALID_INPUT, /group id/);
  await assertRejectsWith(listExpenses(MISSING_ID), ErrorCode.NOT_FOUND, /no group/);
  for (const limit of [0, -1, 1.5, MAX_EXPENSES_PER_LIST + 1, "5", null, NaN]) {
    await assertRejectsWith(listExpenses(group.id, { limit }), ErrorCode.INVALID_INPUT, /limit must be a whole number from 1 to 200/);
  }
  for (let number = 1; number <= 3; number++) {
    await createExpense(group.id, expenseInput(asha, [asha, bela], 100 * number, `e${number}`));
  }
  assert.equal((await listExpenses(group.id, { limit: 2 })).length, 2);
  assert.equal((await listExpenses(group.id, { limit: 1 }))[0].description, "e3");
});

// ---------- updateExpense ----------

test("updateExpense replaces the content, raises the version and keeps the old content in history", async () => {
  const { group, asha, bela, chirag } = await makeGroup();
  const created = await createExpense(group.id, expenseInput(asha, [asha, bela], 1000, "Lunch"));
  const updated = await updateExpense(created.id, 1, expenseInput(bela, [asha, bela, chirag], 3000, "Lunch with Chirag"));

  assert.equal(updated.version, 2);
  assert.equal(updated.description, "Lunch with Chirag");
  assert.equal(updated.payerId, bela);
  assert.equal(updated.totalPaise, 3000);
  assert.equal(updated.shares.length, 3);
  assert.equal(updated.id, created.id);
  assert.equal(updated.createdAt.getTime(), created.createdAt.getTime());
  assert.ok(updated.updatedAt >= created.updatedAt);

  assert.equal(updated.history.length, 1);
  const [previous] = updated.history;
  assert.equal(previous.version, 1);
  assert.equal(previous.description, "Lunch");
  assert.equal(previous.payerId, asha);
  assert.equal(previous.totalPaise, 1000);
  assert.deepEqual(previous.shares, created.shares);
  assert.ok(previous.replacedAt instanceof Date);
  assert.deepEqual(Object.keys(previous).sort(), ["category", "description", "payerId", "replacedAt", "shares", "totalPaise", "version"]);
});

test("updateExpense persists, and getExpense shows the same thing", async () => {
  const { group, asha, bela } = await makeGroup();
  const created = await createExpense(group.id, expenseInput(asha, [asha, bela], 1000));
  const updated = await updateExpense(created.id, 1, expenseInput(asha, [asha, bela], 2000, "Changed"));
  assert.deepEqual(await getExpense(created.id), updated);
});

test("every edit adds one history entry, oldest first, each exactly as the expense was then", async () => {
  const { group, asha, bela } = await makeGroup();
  const v1 = await createExpense(group.id, expenseInput(asha, [asha, bela], 100, "v1"));
  const v2 = await updateExpense(v1.id, 1, expenseInput(asha, [asha, bela], 200, "v2"));
  const v3 = await updateExpense(v1.id, 2, expenseInput(bela, [asha, bela], 300, "v3"));
  const v4 = await updateExpense(v1.id, 3, expenseInput(bela, [asha, bela], 400, "v4"));

  assert.deepEqual(v4.history.map((entry) => entry.version), [1, 2, 3]);
  assert.deepEqual(v4.history.map((entry) => entry.description), ["v1", "v2", "v3"]);
  assert.deepEqual(v4.history.map((entry) => entry.totalPaise), [100, 200, 300]);
  assert.deepEqual(v4.history[0].shares, v1.shares);
  assert.deepEqual(v4.history[1].shares, v2.shares);
  assert.deepEqual(v4.history[2].shares, v3.shares);
  assert.equal(v4.version, 4);
});

test("updateExpense with an out-of-date version is a conflict and changes nothing", async () => {
  const { group, asha, bela } = await makeGroup();
  const created = await createExpense(group.id, expenseInput(asha, [asha, bela], 1000, "original"));
  const second = await updateExpense(created.id, 1, expenseInput(asha, [asha, bela], 2000, "second"));

  await assertRejectsWith(
    updateExpense(created.id, 1, expenseInput(asha, [asha, bela], 9999, "stale edit")),
    ErrorCode.CONFLICT,
    /at version 2, but version 1 was expected/
  );
  assert.deepEqual(await getExpense(created.id), second);
});

test("updateExpense with a version from the future is also a conflict", async () => {
  const { group, asha, bela } = await makeGroup();
  const created = await createExpense(group.id, expenseInput(asha, [asha, bela], 1000));
  await assertRejectsWith(
    updateExpense(created.id, 5, expenseInput(asha, [asha, bela], 2000)),
    ErrorCode.CONFLICT,
    /at version 1, but version 5 was expected/
  );
});

test("updateExpense checks the ids and the expected version", async () => {
  const { group, asha, bela } = await makeGroup();
  const created = await createExpense(group.id, expenseInput(asha, [asha, bela], 1000));
  const input = expenseInput(asha, [asha, bela], 2000);
  await assertRejectsWith(updateExpense("nope", 1, input), ErrorCode.INVALID_INPUT, /expense id/);
  await assertRejectsWith(updateExpense(MISSING_ID, 1, input), ErrorCode.NOT_FOUND, /no expense with id/);
  for (const version of [0, -1, 1.5, "1", null, undefined, NaN]) {
    await assertRejectsWith(updateExpense(created.id, version, input), ErrorCode.INVALID_INPUT, /expected version must be a whole number/);
  }
});

test("updateExpense validates the new content like createExpense, and a rejected update changes nothing", async () => {
  const { group, asha, bela } = await makeGroup();
  const created = await createExpense(group.id, expenseInput(asha, [asha, bela], 1000));

  await assertRejectsWith(
    updateExpense(created.id, 1, { description: "x", payerId: "ghost", totalPaise: 100, shares: [{ memberId: asha, amountPaise: 100 }] }),
    ErrorCode.INVALID_INPUT,
    /is not a member/
  );
  await assertRejectsWith(
    updateExpense(created.id, 1, { description: "x", payerId: asha, totalPaise: 100, shares: [{ memberId: asha, amountPaise: 99 }] }),
    ErrorCode.INVALID_INPUT,
    /add up to 99/
  );
  await assertRejectsWith(updateExpense(created.id, 1, { ...expenseInput(asha, [asha, bela], 0), totalPaise: 0, shares: [{ memberId: asha, amountPaise: 0 }] }), ErrorCode.INVALID_INPUT, /greater than zero/);
  await assertRejectsWith(updateExpense(created.id, 1, null), ErrorCode.INVALID_INPUT, /expense must be an object/);

  assert.deepEqual(await getExpense(created.id), created);
});

test("a voided expense cannot be updated or voided again", async () => {
  const { group, asha, bela } = await makeGroup();
  const created = await createExpense(group.id, expenseInput(asha, [asha, bela], 1000));
  const voided = await voidExpense(created.id, 1);
  await assertRejectsWith(updateExpense(created.id, 2, expenseInput(asha, [asha, bela], 5)), ErrorCode.CONFLICT, /has been voided/);
  await assertRejectsWith(voidExpense(created.id, 2), ErrorCode.CONFLICT, /has been voided/);
  assert.deepEqual(await getExpense(created.id), voided);
});

test("an expense can be edited MAX_EDITS_PER_EXPENSE times and then no more", async () => {
  const { group, asha, bela } = await makeGroup();
  const created = await createExpense(group.id, expenseInput(asha, [asha, bela], 1000));

  // Pretend 99 earlier edits happened (writing the history directly).
  const fake = [];
  for (let number = 1; number <= MAX_EDITS_PER_EXPENSE - 1; number++) {
    fake.push({ version: 1, description: "old", payerId: asha, totalPaise: 1, shares: [], replacedAt: new Date() });
  }
  await Expense.updateOne({ _id: created.id }, { $set: { history: fake } });

  const last = await updateExpense(created.id, 1, expenseInput(asha, [asha, bela], 2000));
  assert.equal(last.history.length, MAX_EDITS_PER_EXPENSE);
  await assertRejectsWith(
    updateExpense(created.id, 2, expenseInput(asha, [asha, bela], 3000)),
    ErrorCode.CONFLICT,
    /already been edited 100 times/
  );
  // voiding is still allowed at the limit
  const voided = await voidExpense(created.id, 2);
  assert.equal(voided.voided, true);
});

// ---------- voidExpense ----------

test("voidExpense marks the expense voided, raises the version and keeps the content in history", async () => {
  const { group, asha, bela } = await makeGroup();
  const created = await createExpense(group.id, expenseInput(asha, [asha, bela], 1000, "Mistake"));
  const voided = await voidExpense(created.id, 1);

  assert.equal(voided.voided, true);
  assert.ok(voided.voidedAt instanceof Date);
  assert.equal(voided.version, 2);
  assert.equal(voided.description, "Mistake", "the voided expense stays readable");
  assert.equal(voided.history.length, 1);
  assert.equal(voided.history[0].version, 1);
  assert.deepEqual(await getExpense(created.id), voided);
});

test("voidExpense checks ids and versions", async () => {
  const { group, asha, bela } = await makeGroup();
  const created = await createExpense(group.id, expenseInput(asha, [asha, bela], 1000));
  await assertRejectsWith(voidExpense("nope", 1), ErrorCode.INVALID_INPUT, /expense id/);
  await assertRejectsWith(voidExpense(MISSING_ID, 1), ErrorCode.NOT_FOUND, /no expense/);
  await assertRejectsWith(voidExpense(created.id, 0), ErrorCode.INVALID_INPUT, /expected version/);
  await assertRejectsWith(voidExpense(created.id, 3), ErrorCode.CONFLICT, /at version 1, but version 3 was expected/);
  assert.equal((await getExpense(created.id)).voided, false);
});

// ---------- concurrency: lost updates ----------

test("ten simultaneous edits made from the same version: exactly one is applied", async () => {
  const { group, asha, bela } = await makeGroup();
  const created = await createExpense(group.id, expenseInput(asha, [asha, bela], 1000, "start"));

  const attempts = [];
  for (let number = 1; number <= 10; number++) {
    attempts.push(updateExpense(created.id, 1, expenseInput(asha, [asha, bela], 1000 + number, `edit ${number}`)));
  }
  const results = await Promise.allSettled(attempts);

  const succeeded = results.filter((result) => result.status === "fulfilled");
  const failed = results.filter((result) => result.status === "rejected");
  assert.equal(succeeded.length, 1);
  assert.equal(failed.length, 9);
  for (const result of failed) {
    assert.ok(result.reason instanceof AppError);
    assert.equal(result.reason.code, ErrorCode.CONFLICT);
  }

  const stored = await getExpense(created.id);
  assert.equal(stored.version, 2);
  assert.equal(stored.history.length, 1, "exactly one old version recorded, none lost or duplicated");
  assert.equal(stored.description, succeeded[0].value.description, "the stored content is the winner's");
  assert.equal(stored.history[0].description, "start");
});

// ---------- concurrency: a rival change between the read and the write ----------
//
// The repository reads an expense, validates, and only then writes. A rival change
// can land in that gap. Timing alone rarely hits it, so these tests make it happen
// on purpose: just before the repository's write (findOneAndUpdate) the given
// action runs first, then the write goes ahead as normal.

async function withRivalBeforeWrite(rivalAction, body) {
  const original = Expense.findOneAndUpdate;
  Expense.findOneAndUpdate = function (...args) {
    Expense.findOneAndUpdate = original; // only the first write is interrupted
    // The repository calls .lean() on what findOneAndUpdate returns; the rival
    // action runs when that call is made, i.e. just before the write is sent.
    return {
      lean: async () => {
        await rivalAction();
        return original.apply(Expense, args).lean();
      },
    };
  };
  try {
    return await body();
  } finally {
    Expense.findOneAndUpdate = original;
  }
}

// A rival edit written straight to the database, the same way a real edit would be:
// new content, version + 1, and the old content pushed into history.
function rivalEdit(expense, description) {
  return () =>
    Expense.updateOne(
      { _id: expense.id, version: expense.version },
      {
        $set: { description },
        $inc: { version: 1 },
        $push: {
          history: {
            version: expense.version,
            description: expense.description,
            payerId: expense.payerId,
            totalPaise: expense.totalPaise,
            shares: expense.shares,
            replacedAt: new Date(),
          },
        },
      }
    );
}

test("an edit whose expense is changed by someone else between its read and its write: conflict, rival change kept", async () => {
  const { group, asha, bela } = await makeGroup();
  const created = await createExpense(group.id, expenseInput(asha, [asha, bela], 1000, "start"));

  await withRivalBeforeWrite(rivalEdit(created, "rival edit"), async () => {
    await assertRejectsWith(
      updateExpense(created.id, 1, expenseInput(asha, [asha, bela], 2000, "my edit")),
      ErrorCode.CONFLICT,
      /at version 2, but version 1 was expected/
    );
  });

  const stored = await getExpense(created.id);
  assert.equal(stored.description, "rival edit", "the rival's change was not overwritten");
  assert.equal(stored.version, 2);
  assert.equal(stored.history.length, 1);
  assert.equal(stored.history[0].description, "start");
});

test("a void whose expense is changed by someone else between its read and its write: conflict, not voided", async () => {
  const { group, asha, bela } = await makeGroup();
  const created = await createExpense(group.id, expenseInput(asha, [asha, bela], 1000, "start"));

  await withRivalBeforeWrite(rivalEdit(created, "rival edit"), async () => {
    await assertRejectsWith(voidExpense(created.id, 1), ErrorCode.CONFLICT, /at version 2, but version 1 was expected/);
  });

  const stored = await getExpense(created.id);
  assert.equal(stored.voided, false, "the void was based on a version that no longer existed");
  assert.equal(stored.description, "rival edit");
  assert.equal(stored.history.length, 1);
});

test("an edit whose expense is voided by someone else between its read and its write: conflict, stays voided", async () => {
  const { group, asha, bela } = await makeGroup();
  const created = await createExpense(group.id, expenseInput(asha, [asha, bela], 1000, "start"));
  const rivalVoid = () =>
    Expense.updateOne(
      { _id: created.id, version: 1 },
      {
        $set: { voidedAt: new Date() },
        $inc: { version: 1 },
        $push: { history: { version: 1, description: "start", payerId: asha, totalPaise: 1000, shares: created.shares, replacedAt: new Date() } },
      }
    );

  await withRivalBeforeWrite(rivalVoid, async () => {
    await assertRejectsWith(
      updateExpense(created.id, 1, expenseInput(asha, [asha, bela], 2000, "my edit")),
      ErrorCode.CONFLICT,
      /has been voided/
    );
  });

  const stored = await getExpense(created.id);
  assert.equal(stored.voided, true);
  assert.equal(stored.description, "start", "the edit did not reach a voided expense");
  assert.equal(stored.history.length, 1);
});

test("an edit and a void made from the same version: exactly one wins", async () => {
  const { group, asha, bela } = await makeGroup();
  const created = await createExpense(group.id, expenseInput(asha, [asha, bela], 1000));
  const results = await Promise.allSettled([
    updateExpense(created.id, 1, expenseInput(asha, [asha, bela], 2000, "edited")),
    voidExpense(created.id, 1),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  const stored = await getExpense(created.id);
  assert.equal(stored.version, 2);
  assert.equal(stored.history.length, 1);
});

test("edits that follow each other (each from the version the previous one produced) all apply", async () => {
  const { group, asha, bela } = await makeGroup();
  const created = await createExpense(group.id, expenseInput(asha, [asha, bela], 1000));
  let version = 1;
  for (let number = 1; number <= 8; number++) {
    const updated = await updateExpense(created.id, version, expenseInput(asha, [asha, bela], 1000 + number, `step ${number}`));
    version = updated.version;
  }
  const stored = await getExpense(created.id);
  assert.equal(stored.version, 9);
  assert.equal(stored.history.length, 8);
  assert.deepEqual(stored.history.map((entry) => entry.version), [1, 2, 3, 4, 5, 6, 7, 8]);
});
