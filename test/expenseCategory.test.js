// The category of an expense: stored, validated, kept in the history, and defaulted for expenses
// stored before categories existed. Against a real MongoDB server started for this file.

import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import { startTestDatabase, stopTestDatabase, emptyAllCollections } from "./dbHarness.js";
import { createGroup } from "../src/db/groupRepository.js";
import { createExpense, getExpense, listExpenses, updateExpense, voidExpense } from "../src/db/expenseRepository.js";
import { Expense } from "../src/db/expenseModel.js";
import { AppError, ErrorCode } from "../src/errors.js";
import { CATEGORIES } from "../src/categories.js";

let database;

before(async () => {
  database = await startTestDatabase();
}, { timeout: 600000 });

afterEach(async () => {
  await emptyAllCollections();
});

after(async () => {
  await stopTestDatabase(database);
});

async function setup() {
  const group = await createGroup("Trip", ["Asha", "Bela"]);
  const [asha, bela] = group.members.map((member) => member.id);
  const content = (changes = {}) => ({
    description: "Dinner",
    payerId: asha,
    totalPaise: 1000,
    shares: [{ memberId: asha, amountPaise: 500 }, { memberId: bela, amountPaise: 500 }],
    ...changes,
  });
  return { group, asha, bela, content };
}

async function assertInvalid(promise) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof AppError);
    assert.equal(error.code, ErrorCode.INVALID_INPUT);
    assert.match(error.message, /category must be one of the listed categories/);
    return true;
  });
}

test("an expense without a category is 'Other'", async () => {
  const { group, content } = await setup();
  assert.equal((await createExpense(group.id, content())).category, "Other");
});

test("every listed category is accepted and stored; capitals and spaces around it do not matter", async () => {
  const { group, content } = await setup();
  for (const category of CATEGORIES) {
    assert.equal((await createExpense(group.id, content({ category }))).category, category);
  }
  assert.equal((await createExpense(group.id, content({ category: "  fOOd " }))).category, "Food");
});

test("a category that is not on the list is refused, whatever it is", async () => {
  const { group, content } = await setup();
  for (const category of ["Groceries", "", "   ", null, 5, {}, [], ["Food"], true]) {
    await assertInvalid(createExpense(group.id, content({ category })));
  }
  assert.equal((await listExpenses(group.id)).length, 0, "nothing was stored");
});

test("the category is part of what is read back: getExpense and listExpenses", async () => {
  const { group, content } = await setup();
  const created = await createExpense(group.id, content({ category: "Travel" }));
  assert.equal((await getExpense(created.id)).category, "Travel");
  assert.equal((await listExpenses(group.id))[0].category, "Travel");
});

test("editing replaces the category, and the old one goes into the history with the rest of the old content", async () => {
  const { group, content } = await setup();
  const v1 = await createExpense(group.id, content({ category: "Food" }));
  const v2 = await updateExpense(v1.id, 1, content({ category: "Entertainment" }));
  assert.equal(v2.category, "Entertainment");
  assert.deepEqual(v2.history.map((entry) => [entry.version, entry.category]), [[1, "Food"]]);

  const v3 = await updateExpense(v2.id, 2, content({ category: "Bills" }));
  assert.deepEqual(v3.history.map((entry) => [entry.version, entry.category]), [[1, "Food"], [2, "Entertainment"]]);
});

test("an edit that leaves out the category resets it to 'Other' (an edit replaces the whole content)", async () => {
  const { group, content } = await setup();
  const v1 = await createExpense(group.id, content({ category: "Food" }));
  const v2 = await updateExpense(v1.id, 1, content());
  assert.equal(v2.category, "Other");
  assert.equal(v2.history[0].category, "Food");
});

test("an edit with a bad category is refused and changes nothing", async () => {
  const { group, content } = await setup();
  const v1 = await createExpense(group.id, content({ category: "Food" }));
  await assertInvalid(updateExpense(v1.id, 1, content({ category: "Nope" })));
  const unchanged = await getExpense(v1.id);
  assert.deepEqual([unchanged.version, unchanged.category, unchanged.history.length], [1, "Food", 0]);
});

test("voiding keeps the category, in the expense and in its history", async () => {
  const { group, content } = await setup();
  const created = await createExpense(group.id, content({ category: "Shopping" }));
  const voided = await voidExpense(created.id, 1);
  assert.equal(voided.category, "Shopping");
  assert.equal(voided.history[0].category, "Shopping");
});

test("expenses stored before categories existed read as 'Other', in their history too, and keep that when edited", async () => {
  const { group, asha, bela, content } = await setup();
  const old = await Expense.collection.insertOne({
    groupId: new mongoose.Types.ObjectId(group.id),
    description: "Old dinner",
    payerId: asha,
    totalPaise: 1000,
    shares: [{ memberId: asha, amountPaise: 500 }, { memberId: bela, amountPaise: 500 }],
    version: 2,
    voidedAt: null,
    history: [{ version: 1, description: "Older", payerId: asha, totalPaise: 900, shares: [{ memberId: asha, amountPaise: 900 }], replacedAt: new Date() }],
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const id = String(old.insertedId);

  const read = await getExpense(id);
  assert.equal(read.category, "Other");
  assert.equal(read.history[0].category, "Other");
  assert.equal((await listExpenses(group.id))[0].category, "Other");

  const edited = await updateExpense(id, 2, content({ description: "Old dinner, fixed", category: "Food" }));
  assert.equal(edited.category, "Food");
  assert.deepEqual(edited.history.map((entry) => [entry.version, entry.category]), [[1, "Other"], [2, "Other"]]);
});

test("the database itself refuses a category that is not on the list, even if the repository were bypassed", async () => {
  const { group, asha } = await setup();
  await assert.rejects(
    Expense.create({
      groupId: group.id,
      description: "x",
      payerId: asha,
      totalPaise: 100,
      shares: [{ memberId: asha, amountPaise: 100 }],
      category: "Nope",
    }),
    (error) => error.name === "ValidationError" && /category/.test(error.message)
  );
  assert.equal(await Expense.countDocuments({}), 0);
});
