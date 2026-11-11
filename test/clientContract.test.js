// The web client's API wrapper and form logic, run against the real server and a real MongoDB.
// Neither of those client files uses React, so this needs no browser and no client dependencies.
// It checks that what the client sends is what the server accepts, and that the server's
// errors come back the way the client expects.

import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";

import { startApiTest, stopApiTest, emptyAllCollections } from "./apiHarness.js";
import { createApiClient, ApiError } from "../client/src/api/client.js";
import { emptyExpenseForm, buildExpensePayload, formFromExpense, emptySettlementForm, buildSettlementPayload } from "../client/src/lib/forms.js";
import { splitEqually } from "../src/splits.js";
import { makeRandom } from "./prng.js";

let running;
let api;

before(async () => {
  running = await startApiTest();
  api = createApiClient({ baseUrl: running.baseUrl });
}, { timeout: 600000 });

afterEach(async () => {
  await emptyAllCollections();
});

after(async () => {
  await stopApiTest(running);
});

async function newGroup() {
  const group = await api.createGroup("Contract", ["Asha", "Bela", "Chirag"]);
  return { group, ids: group.members.map((member) => member.id) };
}

test("the whole journey through the client: group, expenses, balances, settling up, edit, void, history", async () => {
  const { group, ids } = await newGroup();
  const [asha, bela, chirag] = ids;
  assert.equal((await api.listGroups())[0].id, group.id);
  assert.equal((await api.getGroup(group.id)).name, "Contract");

  const dinner = await api.createExpense(group.id, { description: "Dinner", payerId: asha, totalPaise: 9000, shares: splitEqually(9000, ids) });
  const taxi = await api.createExpense(group.id, { description: "Taxi", payerId: bela, totalPaise: 1000, shares: splitEqually(1000, [asha, bela]) });
  assert.equal(dinner.version, 1);

  assert.deepEqual((await api.getBalances(group.id)).map((entry) => entry.balancePaise), [5500, -2500, -3000]);
  const payments = await api.getSuggestedPayments(group.id);
  assert.deepEqual(payments, [
    { fromMemberId: chirag, toMemberId: asha, amountPaise: 3000 },
    { fromMemberId: bela, toMemberId: asha, amountPaise: 2500 },
  ]);

  const recorded = [];
  for (const payment of payments) recorded.push(await api.recordSettlement(group.id, payment));
  assert.deepEqual((await api.getBalances(group.id)).map((entry) => entry.balancePaise), [0, 0, 0]);
  assert.equal((await api.listSettlements(group.id, { limit: 200 })).length, 2);

  // edit with the version we saw, then see the history
  const edited = await api.updateExpense(dinner.id, dinner.version, { description: "Dinner and cab", payerId: asha, totalPaise: 9600, shares: splitEqually(9600, ids) });
  assert.equal(edited.version, 2);
  assert.deepEqual((await api.getExpense(dinner.id)).history.map((old) => old.description), ["Dinner"]);

  // void an expense: it disappears from the normal list and from the balances
  await api.voidExpense(taxi.id, taxi.version);
  assert.deepEqual((await api.listExpenses(group.id, { limit: 200 })).map((expense) => expense.id), [dinner.id]);
  assert.deepEqual((await api.listExpenses(group.id, { limit: 200, includeVoided: true })).map((expense) => expense.voided), [true, false]);

  // void a settlement and the debt returns
  await api.voidSettlement(recorded[0].id);
  assert.ok((await api.getSuggestedPayments(group.id)).length > 0);

  const bigger = await api.addMember(group.id, "Dina");
  assert.equal(bigger.members.length, 4);
});

test("server errors arrive as ApiError with the server's status, code and message", async () => {
  const { group, ids } = await newGroup();
  const missing = "0123456789abcdef01234567";

  const notFound = await api.getGroup(missing).catch((error) => error);
  assert.ok(notFound instanceof ApiError);
  assert.deepEqual([notFound.status, notFound.code], [404, "not_found"]);

  const malformed = await api.getGroup("abc").catch((error) => error);
  assert.deepEqual([malformed.status, malformed.code], [400, "invalid_input"]);
  assert.match(malformed.message, /24-character hex string/);

  const invalid = await api.createGroup("", []).catch((error) => error);
  assert.deepEqual([invalid.status, invalid.code], [400, "invalid_input"]);

  const expense = await api.createExpense(group.id, { description: "x", payerId: ids[0], totalPaise: 100, shares: splitEqually(100, ids) });
  await api.updateExpense(expense.id, 1, { description: "y", payerId: ids[0], totalPaise: 100, shares: splitEqually(100, ids) });
  const stale = await api.updateExpense(expense.id, 1, { description: "z", payerId: ids[0], totalPaise: 100, shares: splitEqually(100, ids) }).catch((error) => error);
  assert.deepEqual([stale.status, stale.code], [409, "conflict"]);
  assert.match(stale.message, /at version 2, but version 1 was expected/);

  const duplicate = await api.addMember(group.id, "asha").catch((error) => error);
  assert.deepEqual([duplicate.status, duplicate.code], [409, "conflict"]);
});

test("when nothing is listening the client reports a network error with status 0", async () => {
  const deadClient = createApiClient({ baseUrl: "http://127.0.0.1:1" });
  const error = await deadClient.listGroups().catch((caught) => caught);
  assert.ok(error instanceof ApiError);
  assert.deepEqual([error.status, error.code], [0, "network_error"]);
});

test("the client's form logic only produces expenses the server accepts (seeded random forms)", async () => {
  const { group, ids } = await newGroup();
  const members = group.members;
  const random = makeRandom(2718);

  for (let run = 0; run < 120; run++) {
    const rupees = random.nextInt(0, 5000);
    const paise = random.nextInt(0, 99);
    const amountText = random.nextInt(0, 3) === 0 ? String(rupees || 1) : `${rupees}.${String(paise).padStart(2, "0")}`;
    const participantIds = ids.filter(() => random.nextInt(0, 1) === 1);
    if (participantIds.length === 0) participantIds.push(ids[random.nextInt(0, 2)]);

    const form = { ...emptyExpenseForm(members), description: `random ${run}`, amountText, payerId: ids[random.nextInt(0, 2)], participantIds };
    if (amountText === "0.00" || Number(amountText) === 0) continue; // a zero amount is refused by the form itself (tested elsewhere)

    const built = buildExpensePayload(form, members);
    assert.equal(built.ok, true, JSON.stringify(built));

    const stored = await api.createExpense(group.id, built.payload);
    const sum = stored.shares.reduce((total, share) => total + share.amountPaise, 0);
    assert.equal(sum, stored.totalPaise, `run ${run}`);

    // and the stored expense reads back into the same form (so editing starts from what was saved)
    const again = buildExpensePayload(formFromExpense(stored, members), members);
    assert.deepEqual(again.payload, built.payload, `run ${run}`);
  }
});

test("exact-amount forms built by the client are accepted too, and the client refuses what the server would", async () => {
  const { group, ids } = await newGroup();
  const members = group.members;
  const [asha, bela, chirag] = ids;

  const exact = {
    ...emptyExpenseForm(members),
    description: "Hotel",
    amountText: "100",
    splitMode: "exact",
    exactAmountTexts: { [asha]: "70", [bela]: "30", [chirag]: "0" },
  };
  const built = buildExpensePayload(exact, members);
  assert.equal(built.ok, true);
  const stored = await api.createExpense(group.id, built.payload);
  assert.deepEqual(stored.shares.map((share) => share.amountPaise), [7000, 3000, 0]);

  const off = buildExpensePayload({ ...exact, exactAmountTexts: { [asha]: "70", [bela]: "30", [chirag]: "1" } }, members);
  assert.equal(off.ok, false);
  const wouldBeRefused = await api.createExpense(group.id, { description: "Hotel", payerId: asha, totalPaise: 10000, shares: [{ memberId: asha, amountPaise: 7000 }, { memberId: bela, amountPaise: 3000 }, { memberId: chirag, amountPaise: 100 }] }).catch((error) => error);
  assert.equal(wouldBeRefused.status, 400);
});

test("settlement payloads built by the client are accepted by the server", async () => {
  const { group, ids } = await newGroup();
  const form = { ...emptySettlementForm(group.members), fromMemberId: ids[2], toMemberId: ids[0], amountText: "12.34" };
  const built = buildSettlementPayload(form, group.members);
  assert.equal(built.ok, true);
  const stored = await api.recordSettlement(group.id, built.payload);
  assert.equal(stored.amountPaise, 1234);
});
