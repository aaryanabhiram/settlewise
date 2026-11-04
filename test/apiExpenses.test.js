// Expense and balance endpoints, tested over real HTTP against a real MongoDB.

import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";

import { startApiTest, stopApiTest, emptyAllCollections, createGroupViaApi } from "./apiHarness.js";
import { splitEqually } from "../src/splits.js";

const HEX_ID = /^[0-9a-f]{24}$/;
const MISSING_ID = "0123456789abcdef01234567";

let running;
let call;

before(async () => {
  running = await startApiTest();
  call = running.call;
}, { timeout: 600000 });

afterEach(async () => {
  await emptyAllCollections();
});

after(async () => {
  await stopApiTest(running);
});

function assertError(response, status, code, messagePattern) {
  assert.equal(response.status, status, response.text);
  assert.deepEqual(Object.keys(response.body), ["error"]);
  assert.equal(response.body.error.code, code);
  assert.match(response.body.error.message, messagePattern);
}

// The JSON body of an expense: `payerId` pays `totalPaise`, shared equally between `memberIds`.
function expenseBody(payerId, memberIds, totalPaise, description = "Dinner") {
  return { description, payerId, totalPaise, shares: splitEqually(totalPaise, memberIds) };
}

async function groupWithExpense() {
  const { group, ids } = await createGroupViaApi(call);
  const created = await call("POST", `/groups/${group.id}/expenses`, expenseBody(ids[0], ids, 9000));
  assert.equal(created.status, 201, created.text);
  return { group, ids, expense: created.body };
}

test("POST /groups/:groupId/expenses: 201, a Location header and the expense at version 1", async () => {
  const { group, ids } = await createGroupViaApi(call);
  const response = await call("POST", `/groups/${group.id}/expenses`, expenseBody(ids[0], ids, 9000, "  Dinner "));

  assert.equal(response.status, 201);
  const expense = response.body;
  assert.match(expense.id, HEX_ID);
  assert.equal(response.headers.get("location"), `/expenses/${expense.id}`);
  assert.equal(expense.groupId, group.id);
  assert.equal(expense.description, "Dinner");
  assert.equal(expense.payerId, ids[0]);
  assert.equal(expense.totalPaise, 9000);
  assert.deepEqual(expense.shares, ids.map((memberId) => ({ memberId, amountPaise: 3000 })));
  assert.equal(expense.version, 1);
  assert.equal(expense.voided, false);
  assert.equal(expense.voidedAt, null);
  assert.deepEqual(expense.history, []);
  assert.doesNotMatch(response.text, /_id|__v/);
});

test("GET /expenses/:expenseId returns the same expense, history included", async () => {
  const { expense } = await groupWithExpense();
  const response = await call("GET", `/expenses/${expense.id}`);
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, expense);
});

test("expense routes: 404 for an unknown id, 400 for a malformed one", async () => {
  assertError(await call("GET", `/expenses/${MISSING_ID}`), 404, "not_found", /no expense/);
  assertError(await call("GET", "/expenses/nope"), 400, "invalid_input", /expense id/);
  assertError(await call("PUT", `/expenses/${MISSING_ID}`, { expectedVersion: 1 }), 404, "not_found", /no expense/);
  assertError(await call("POST", `/expenses/${MISSING_ID}/void`, { expectedVersion: 1 }), 404, "not_found", /no expense/);
  assertError(await call("POST", `/groups/${MISSING_ID}/expenses`, {}), 404, "not_found", /no group/);
});

test("POST expenses: invalid content gives 400 with an explanatory message", async () => {
  const { group, ids } = await createGroupViaApi(call);
  const path = `/groups/${group.id}/expenses`;
  const good = expenseBody(ids[0], ids, 9000);

  assertError(await call("POST", path, { ...good, totalPaise: 0, shares: [{ memberId: ids[0], amountPaise: 0 }] }), 400, "invalid_input", /greater than zero/);
  assertError(await call("POST", path, { ...good, totalPaise: 10.5 }), 400, "invalid_input", /total must/);
  assertError(await call("POST", path, { ...good, totalPaise: "9000" }), 400, "invalid_input", /total must/);
  assertError(await call("POST", path, { ...good, payerId: MISSING_ID }), 400, "invalid_input", /payer .* is not a member/);
  assertError(await call("POST", path, { ...good, description: "" }), 400, "invalid_input", /description/);
  assertError(await call("POST", path, { ...good, shares: [{ memberId: ids[0], amountPaise: 1 }] }), 400, "invalid_input", /add up to 1 paise/);
  assertError(await call("POST", path, { ...good, shares: "all" }), 400, "invalid_input", /share list must be a non-empty array/);
});

test("GET /groups/:groupId/expenses lists newest first, hides voided ones unless asked, checks the query", async () => {
  const { group, ids } = await createGroupViaApi(call);
  const base = `/groups/${group.id}/expenses`;
  const first = (await call("POST", base, expenseBody(ids[0], ids, 100, "one"))).body;
  const second = (await call("POST", base, expenseBody(ids[0], ids, 200, "two"))).body;
  await call("POST", `/expenses/${first.id}/void`, { expectedVersion: 1 });

  const normal = await call("GET", base);
  assert.equal(normal.status, 200);
  assert.deepEqual(Object.keys(normal.body), ["expenses"]);
  assert.deepEqual(normal.body.expenses.map((expense) => expense.id), [second.id]);
  assert.equal("history" in normal.body.expenses[0], false, "lists do not carry history");

  const all = await call("GET", `${base}?includeVoided=true`);
  assert.deepEqual(all.body.expenses.map((expense) => expense.id), [second.id, first.id]);
  assert.equal((await call("GET", `${base}?limit=1`)).body.expenses.length, 1);

  assertError(await call("GET", `${base}?includeVoided=yes`), 400, "invalid_input", /includeVoided must be true or false/);
  assertError(await call("GET", `${base}?limit=0`), 400, "invalid_input", /limit must be a whole number from 1 to 200/);
  assertError(await call("GET", `${base}?limit=x`), 400, "invalid_input", /limit must be a whole number$/);
});

test("PUT /expenses/:expenseId replaces the content: 200, version 2 and the old content in history", async () => {
  const { ids, expense } = await groupWithExpense();
  const response = await call("PUT", `/expenses/${expense.id}`, { expectedVersion: 1, ...expenseBody(ids[1], ids, 9600, "Dinner and taxi") });

  assert.equal(response.status, 200, response.text);
  assert.equal(response.body.version, 2);
  assert.equal(response.body.description, "Dinner and taxi");
  assert.equal(response.body.payerId, ids[1]);
  assert.equal(response.body.history.length, 1);
  assert.equal(response.body.history[0].version, 1);
  assert.equal(response.body.history[0].description, "Dinner");
  assert.equal(response.body.history[0].totalPaise, 9000);
  assert.deepEqual((await call("GET", `/expenses/${expense.id}`)).body, response.body);
});

test("PUT with an out-of-date version is 409 and changes nothing", async () => {
  const { ids, expense } = await groupWithExpense();
  const second = await call("PUT", `/expenses/${expense.id}`, { expectedVersion: 1, ...expenseBody(ids[0], ids, 9600) });
  const stale = await call("PUT", `/expenses/${expense.id}`, { expectedVersion: 1, ...expenseBody(ids[0], ids, 1200, "late") });

  assertError(stale, 409, "conflict", /at version 2, but version 1 was expected/);
  assert.deepEqual((await call("GET", `/expenses/${expense.id}`)).body, second.body);
});

test("PUT and void need a usable expectedVersion: 400 otherwise", async () => {
  const { ids, expense } = await groupWithExpense();
  const content = expenseBody(ids[0], ids, 9600);
  for (const expectedVersion of [undefined, null, 0, -1, 1.5, "1", true]) {
    assertError(await call("PUT", `/expenses/${expense.id}`, { ...content, expectedVersion }), 400, "invalid_input", /expected version must be a whole number/);
    assertError(await call("POST", `/expenses/${expense.id}/void`, { expectedVersion }), 400, "invalid_input", /expected version must be a whole number/);
  }
  assert.equal((await call("GET", `/expenses/${expense.id}`)).body.version, 1);
});

test("PUT with invalid new content is 400 and changes nothing", async () => {
  const { ids, expense } = await groupWithExpense();
  assertError(
    await call("PUT", `/expenses/${expense.id}`, { expectedVersion: 1, ...expenseBody(ids[0], ids, 9000), payerId: "ghost" }),
    400, "invalid_input", /is not a member/
  );
  assert.deepEqual((await call("GET", `/expenses/${expense.id}`)).body, expense);
});

test("POST /expenses/:expenseId/void: 200 voided; again 409; editing it 409", async () => {
  const { ids, expense } = await groupWithExpense();
  const voided = await call("POST", `/expenses/${expense.id}/void`, { expectedVersion: 1 });
  assert.equal(voided.status, 200);
  assert.equal(voided.body.voided, true);
  assert.equal(voided.body.version, 2);
  assert.equal(voided.body.description, "Dinner", "a voided expense stays readable");

  assertError(await call("POST", `/expenses/${expense.id}/void`, { expectedVersion: 2 }), 409, "conflict", /has been voided/);
  assertError(await call("PUT", `/expenses/${expense.id}`, { expectedVersion: 2, ...expenseBody(ids[0], ids, 100) }), 409, "conflict", /has been voided/);
});

test("PUT and void need a JSON body", async () => {
  const { expense } = await groupWithExpense();
  assertError(await call("PUT", `/expenses/${expense.id}`), 400, "invalid_input", /request body must be a JSON object/);
  assertError(await call("POST", `/expenses/${expense.id}/void`), 400, "invalid_input", /request body must be a JSON object/);
});

test("ten simultaneous PUTs from the same version over HTTP: exactly one 200, nine 409, history kept once", async () => {
  const { ids, expense } = await groupWithExpense();
  const responses = await Promise.all(
    Array.from({ length: 10 }, (_, index) =>
      call("PUT", `/expenses/${expense.id}`, { expectedVersion: 1, ...expenseBody(ids[0], ids, 9001 + index, `edit ${index}`) })
    )
  );
  assert.equal(responses.filter((response) => response.status === 200).length, 1);
  assert.equal(responses.filter((response) => response.status === 409).length, 9);
  for (const response of responses.filter((item) => item.status === 409)) {
    assert.equal(response.body.error.code, "conflict");
  }
  const stored = (await call("GET", `/expenses/${expense.id}`)).body;
  assert.equal(stored.version, 2);
  assert.equal(stored.history.length, 1);
  assert.equal(stored.history[0].description, "Dinner");
});

test("GET balances and suggested payments follow the stored expenses", async () => {
  const { group, ids } = await createGroupViaApi(call);
  const [asha, bela, chirag] = ids;
  const base = `/groups/${group.id}`;

  const empty = await call("GET", `${base}/balances`);
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body, { balances: ids.map((memberId) => ({ memberId, balancePaise: 0 })) });
  assert.deepEqual((await call("GET", `${base}/suggested-payments`)).body, { payments: [] });

  await call("POST", `${base}/expenses`, expenseBody(asha, ids, 9000));
  const second = (await call("POST", `${base}/expenses`, expenseBody(bela, [asha, bela], 1000))).body;

  assert.deepEqual((await call("GET", `${base}/balances`)).body.balances.map((entry) => entry.balancePaise), [5500, -2500, -3000]);
  assert.deepEqual((await call("GET", `${base}/suggested-payments`)).body, {
    payments: [
      { fromMemberId: chirag, toMemberId: asha, amountPaise: 3000 },
      { fromMemberId: bela, toMemberId: asha, amountPaise: 2500 },
    ],
  });

  await call("POST", `/expenses/${second.id}/void`, { expectedVersion: 1 });
  assert.deepEqual((await call("GET", `${base}/balances`)).body.balances.map((entry) => entry.balancePaise), [6000, -3000, -3000]);
});

test("balances and suggested payments: 404 for an unknown group, 400 for a malformed id", async () => {
  for (const path of ["balances", "suggested-payments"]) {
    assertError(await call("GET", `/groups/${MISSING_ID}/${path}`), 404, "not_found", /no group/);
    assertError(await call("GET", `/groups/nope/${path}`), 400, "invalid_input", /group id/);
  }
});
