// Leaving, removing, taking a group off one's list, deleting a group and bringing someone back,
// over real HTTP against a real MongoDB.
//
// The cast: Asha (the default logged-in user) creates the group and leads it; Bela is a registered
// member; Dev is only a name in the group; Carol is registered but not a member.

import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";

import { startApiTest, stopApiTest, emptyAllCollections, createGroupViaApi } from "./apiHarness.js";
import { Expense } from "../src/db/expenseModel.js";
import { Settlement } from "../src/db/settlementModel.js";

const MISSING_ID = "0123456789abcdef01234567";

let running;
let asha;
let bela;
let carol;

before(async () => {
  running = await startApiTest();
  asha = { call: running.call, user: running.user };
  bela = await running.registerClient("Bela");
  carol = await running.registerClient("Carol");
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

// Asha's group "Goa" with Dev (a name) and Bela (an account) added. Members: Asha, Dev, Bela.
async function goa() {
  const { group } = await createGroupViaApi(asha.call, "Goa", ["Dev"]);
  const added = await asha.call("POST", `/groups/${group.id}/members`, { email: bela.email });
  assert.equal(added.status, 201, added.text);
  const [ashaId, devId, belaId] = added.body.members.map((member) => member.id);
  return { group: added.body, id: group.id, ashaId, devId, belaId };
}

async function dinner(groupId, payerId, total, shares, call = asha.call) {
  const response = await call("POST", `/groups/${groupId}/expenses`, {
    description: "Dinner",
    payerId,
    totalPaise: total,
    shares: shares.map(([memberId, amountPaise]) => ({ memberId, amountPaise })),
  });
  assert.equal(response.status, 201, response.text);
  return response.body;
}

function leftFlags(group) {
  return group.members.map((member) => member.left);
}

// ---------- leaving ----------

test("POST /groups/:id/leave: a settled member leaves, and is marked as having left in the group", async () => {
  const { id, belaId } = await goa();
  const response = await bela.call("POST", `/groups/${id}/leave`);

  assert.equal(response.status, 200, response.text);
  const gone = response.body.members.find((member) => member.id === belaId);
  assert.equal(gone.left, true);
  assert.equal(typeof gone.leftAt, "string", "the time is sent as text");
  assert.deepEqual(leftFlags(response.body), [false, false, true]);
});

test("leaving is refused with a 409 and the amount while the balance is not zero", async () => {
  const { id, ashaId, belaId } = await goa();
  await dinner(id, ashaId, 9000, [[ashaId, 4500], [belaId, 4500]]);
  assertError(await bela.call("POST", `/groups/${id}/leave`), 409, "conflict", /Bela is not settled up \(owes ₹45\.00\)/);

  const group = (await bela.call("GET", `/groups/${id}`)).body;
  assert.deepEqual(leftFlags(group), [false, false, false]);
});

test("the leader cannot leave: 403", async () => {
  const { id } = await goa();
  assertError(await asha.call("POST", `/groups/${id}/leave`), 403, "forbidden", /cannot leave it; delete the group instead/);
});

test("leaving twice is a 409; a stranger gets the same 404 as for a group that does not exist", async () => {
  const { id } = await goa();
  assert.equal((await bela.call("POST", `/groups/${id}/leave`)).status, 200);
  assertError(await bela.call("POST", `/groups/${id}/leave`), 409, "conflict", /already left/);

  const stranger = await carol.call("POST", `/groups/${id}/leave`);
  const missing = await carol.call("POST", `/groups/${MISSING_ID}/leave`);
  assertError(stranger, 404, "not_found", /no group with id/);
  assert.equal(stranger.body.error.message.replace(id, "X"), missing.body.error.message.replace(MISSING_ID, "X"));
});

// ---------- what someone who left can still do ----------

test("someone who left can still read the group, its balances, expenses and payments, and still lists it", async () => {
  const { id, ashaId, belaId } = await goa();
  await dinner(id, ashaId, 9000, [[ashaId, 4500], [belaId, 4500]]);
  await asha.call("POST", `/groups/${id}/settlements`, { fromMemberId: belaId, toMemberId: ashaId, amountPaise: 4500 });
  assert.equal((await bela.call("POST", `/groups/${id}/leave`)).status, 200);

  for (const path of ["", "/balances", "/suggested-payments", "/expenses", "/settlements"]) {
    const response = await bela.call("GET", `/groups/${id}${path}`);
    assert.equal(response.status, 200, `${path}: ${response.text}`);
  }
  const expenses = (await bela.call("GET", `/groups/${id}/expenses`)).body.expenses;
  assert.equal((await bela.call("GET", `/expenses/${expenses[0].id}`)).status, 200);
  assert.deepEqual((await bela.call("GET", "/groups")).body.groups.map((group) => group.id), [id]);
});

test("someone who left can change nothing: 403 on every route that writes", async () => {
  const { id, ashaId, devId } = await goa();
  const expense = await dinner(id, ashaId, 9000, [[ashaId, 4500], [devId, 4500]]);
  const payment = (await asha.call("POST", `/groups/${id}/settlements`, { fromMemberId: devId, toMemberId: ashaId, amountPaise: 100 })).body;
  assert.equal((await bela.call("POST", `/groups/${id}/leave`)).status, 200);

  const attempts = [
    ["POST", `/groups/${id}/members`, { name: "Esha" }],
    ["POST", `/groups/${id}/expenses`, { description: "x", payerId: ashaId, totalPaise: 100, shares: [{ memberId: ashaId, amountPaise: 100 }] }],
    ["PUT", `/expenses/${expense.id}`, { description: "x", payerId: ashaId, totalPaise: 100, shares: [{ memberId: ashaId, amountPaise: 100 }], expectedVersion: 1 }],
    ["POST", `/expenses/${expense.id}/void`, { expectedVersion: 1 }],
    ["POST", `/groups/${id}/settlements`, { fromMemberId: devId, toMemberId: ashaId, amountPaise: 100 }],
    ["POST", `/settlements/${payment.id}/void`],
  ];
  for (const [method, path, body] of attempts) {
    assertError(await bela.call(method, path, body), 403, "forbidden", /you have left this group/);
  }
  // nothing changed
  assert.equal((await asha.call("GET", `/groups/${id}/expenses`)).body.expenses.length, 1);
  assert.equal((await asha.call("GET", `/expenses/${expense.id}`)).body.version, 1);
});

// ---------- records cannot involve someone who left ----------

test("a new expense or payment that names someone who left is a 409 for the others too", async () => {
  const { id, ashaId, belaId } = await goa();
  assert.equal((await bela.call("POST", `/groups/${id}/leave`)).status, 200);

  const expense = await asha.call("POST", `/groups/${id}/expenses`, {
    description: "Taxi",
    payerId: ashaId,
    totalPaise: 1000,
    shares: [{ memberId: ashaId, amountPaise: 500 }, { memberId: belaId, amountPaise: 500 }],
  });
  assertError(expense, 409, "conflict", /"Bela" left the group/);
  const payment = await asha.call("POST", `/groups/${id}/settlements`, { fromMemberId: ashaId, toMemberId: belaId, amountPaise: 100 });
  assertError(payment, 409, "conflict", /"Bela" left the group/);
});

// ---------- removing a member ----------

test("POST /groups/:id/members/:memberId/remove: the leader removes someone, with an account or only a name", async () => {
  const { id, devId, belaId } = await goa();
  const first = await asha.call("POST", `/groups/${id}/members/${devId}/remove`);
  assert.equal(first.status, 200, first.text);
  assert.deepEqual(leftFlags(first.body), [false, true, false]);
  const second = await asha.call("POST", `/groups/${id}/members/${belaId}/remove`);
  assert.deepEqual(leftFlags(second.body), [false, true, true]);
});

test("a removed member can still read the group, as if they had left", async () => {
  const { id, belaId } = await goa();
  assert.equal((await asha.call("POST", `/groups/${id}/members/${belaId}/remove`)).status, 200);
  assert.equal((await bela.call("GET", `/groups/${id}`)).status, 200);
  assertError(await bela.call("POST", `/groups/${id}/expenses`, {}), 403, "forbidden", /you have left/);
});

test("removing is refused while the member's balance is not zero", async () => {
  const { id, ashaId, devId } = await goa();
  await dinner(id, ashaId, 6000, [[ashaId, 3000], [devId, 3000]]);
  assertError(await asha.call("POST", `/groups/${id}/members/${devId}/remove`), 409, "conflict", /Dev is not settled up \(owes ₹30\.00\)/);
});

test("only the leader may remove: another member gets 403, a stranger 404, and the leader cannot be removed", async () => {
  const { id, ashaId, devId } = await goa();
  assertError(await bela.call("POST", `/groups/${id}/members/${devId}/remove`), 403, "forbidden", /only the person who created the group/);
  assertError(await carol.call("POST", `/groups/${id}/members/${devId}/remove`), 404, "not_found", /no group with id/);
  assertError(await asha.call("POST", `/groups/${id}/members/${ashaId}/remove`), 403, "forbidden", /cannot be removed/);
  assertError(await asha.call("POST", `/groups/${id}/members/${MISSING_ID}/remove`), 404, "not_found", /no member with id/);
  assertError(await asha.call("POST", `/groups/${id}/members/not-an-id/remove`), 400, "invalid_input", /member id/);
  assert.deepEqual(leftFlags((await asha.call("GET", `/groups/${id}`)).body), [false, false, false]);
});

test("removing someone twice is a 409", async () => {
  const { id, devId } = await goa();
  await asha.call("POST", `/groups/${id}/members/${devId}/remove`);
  assertError(await asha.call("POST", `/groups/${id}/members/${devId}/remove`), 409, "conflict", /already left/);
});

// ---------- taking a group off one's list ----------

test("POST /groups/:id/hide: after leaving, the group disappears from that person's list and cannot be opened", async () => {
  const { id } = await goa();
  await bela.call("POST", `/groups/${id}/leave`);

  const response = await bela.call("POST", `/groups/${id}/hide`);
  assert.equal(response.status, 200, response.text);
  assert.deepEqual(response.body, { hidden: true });

  assert.deepEqual((await bela.call("GET", "/groups")).body.groups, []);
  assertError(await bela.call("GET", `/groups/${id}`), 404, "not_found", /no group with id/);
  assertError(await bela.call("GET", `/groups/${id}/expenses`), 404, "not_found", /no group with id/);
  assertError(await bela.call("POST", `/groups/${id}/leave`), 404, "not_found", /no group with id/);
  assertError(await bela.call("POST", `/groups/${id}/hide`), 404, "not_found", /no group with id/);
});

test("taking a group off the list does not touch the group for the others", async () => {
  const { id } = await goa();
  await bela.call("POST", `/groups/${id}/leave`);
  await bela.call("POST", `/groups/${id}/hide`);

  const group = (await asha.call("GET", `/groups/${id}`)).body;
  assert.equal(group.members.length, 3);
  assert.deepEqual(leftFlags(group), [false, false, true]);
  assert.deepEqual((await asha.call("GET", "/groups")).body.groups.map((listed) => listed.id), [id]);
});

test("a member who is still in the group cannot take it off their list: 409", async () => {
  const { id } = await goa();
  assertError(await bela.call("POST", `/groups/${id}/hide`), 409, "conflict", /leave the group before/);
  assert.deepEqual((await bela.call("GET", "/groups")).body.groups.map((listed) => listed.id), [id]);
});

test("a stranger who tries to hide a group gets 404", async () => {
  const { id } = await goa();
  assertError(await carol.call("POST", `/groups/${id}/hide`), 404, "not_found", /no group with id/);
});

// ---------- deleting a group ----------

test("DELETE /groups/:id: the leader deletes the group with its expenses and payments, for everybody", async () => {
  const { id, ashaId, devId } = await goa();
  const expense = await dinner(id, ashaId, 6000, [[ashaId, 3000], [devId, 3000]]);
  const payment = (await asha.call("POST", `/groups/${id}/settlements`, { fromMemberId: devId, toMemberId: ashaId, amountPaise: 100 })).body;

  const response = await asha.call("DELETE", `/groups/${id}`);
  assert.equal(response.status, 200, response.text);
  assert.deepEqual(response.body, { deleted: true });

  for (const caller of [asha, bela]) {
    assertError(await caller.call("GET", `/groups/${id}`), 404, "not_found", /no group with id/);
    assert.deepEqual((await caller.call("GET", "/groups")).body.groups, []);
  }
  assertError(await asha.call("GET", `/expenses/${expense.id}`), 404, "not_found", /no expense with id/);
  assertError(await asha.call("POST", `/settlements/${payment.id}/void`), 404, "not_found", /no settlement with id/);
  assert.equal(await Expense.countDocuments({ groupId: id }), 0);
  assert.equal(await Settlement.countDocuments({ groupId: id }), 0);
});

test("only the leader may delete: another member gets 403, a stranger 404, and nothing is lost", async () => {
  const { id, ashaId, devId } = await goa();
  await dinner(id, ashaId, 6000, [[ashaId, 3000], [devId, 3000]]);

  assertError(await bela.call("DELETE", `/groups/${id}`), 403, "forbidden", /only the person who created the group can delete it/);
  assertError(await carol.call("DELETE", `/groups/${id}`), 404, "not_found", /no group with id/);
  assert.equal((await asha.call("GET", `/groups/${id}/expenses`)).body.expenses.length, 1);
});

test("someone who left cannot delete the group either; deleting twice is a 404", async () => {
  const { id } = await goa();
  await bela.call("POST", `/groups/${id}/leave`);
  assertError(await bela.call("DELETE", `/groups/${id}`), 403, "forbidden", /only the person who created/);

  assert.equal((await asha.call("DELETE", `/groups/${id}`)).status, 200);
  assertError(await asha.call("DELETE", `/groups/${id}`), 404, "not_found", /no group with id/);
});

// ---------- bringing someone back ----------

test("POST /groups/:id/members/:memberId/add-back: the leader brings back someone who left; they can use the group again", async () => {
  const { id, devId, belaId } = await goa();
  await bela.call("POST", `/groups/${id}/leave`);
  await asha.call("POST", `/groups/${id}/members/${devId}/remove`);

  const first = await asha.call("POST", `/groups/${id}/members/${belaId}/add-back`);
  assert.equal(first.status, 200, first.text);
  const second = await asha.call("POST", `/groups/${id}/members/${devId}/add-back`);
  assert.deepEqual(leftFlags(second.body), [false, false, false]);
  assert.deepEqual(second.body.members.map((member) => member.id).slice(1), [devId, belaId], "the same members, not new ones");

  await dinner(id, belaId, 1000, [[belaId, 500], [devId, 500]], bela.call);
});

test("only the leader brings someone back: another member gets 403, a stranger 404; a member who is in the group gets 409", async () => {
  const { id, ashaId, devId } = await goa();
  await asha.call("POST", `/groups/${id}/members/${devId}/remove`);
  assertError(await bela.call("POST", `/groups/${id}/members/${devId}/add-back`), 403, "forbidden", /only the person who created the group can add back/);
  assertError(await carol.call("POST", `/groups/${id}/members/${devId}/add-back`), 404, "not_found", /no group with id/);
  assertError(await asha.call("POST", `/groups/${id}/members/${ashaId}/add-back`), 409, "conflict", /already in the group/);
  assertError(await asha.call("POST", `/groups/${id}/members/${MISSING_ID}/add-back`), 404, "not_found", /no member with id/);
});

test("adding by name or email someone who left is a 409 that points to the leader, not a second copy of them", async () => {
  const { id, devId } = await goa();
  await asha.call("POST", `/groups/${id}/members/${devId}/remove`);
  await bela.call("POST", `/groups/${id}/leave`);
  assertError(await asha.call("POST", `/groups/${id}/members`, { name: "Dev" }), 409, "conflict", /Dev left the group; the person who created it can add them back/);
  assertError(await asha.call("POST", `/groups/${id}/members`, { email: bela.email }), 409, "conflict", /Bela left the group/);
  assert.equal((await asha.call("GET", `/groups/${id}`)).body.members.length, 3);
});

// ---------- login and forged requests ----------

test("the new routes need a login", async () => {
  const { id, devId } = await goa();
  const attempts = [
    ["POST", `/groups/${id}/leave`],
    ["POST", `/groups/${id}/members/${devId}/remove`],
    ["POST", `/groups/${id}/members/${devId}/add-back`],
    ["POST", `/groups/${id}/hide`],
    ["DELETE", `/groups/${id}`],
  ];
  for (const [method, path] of attempts) {
    assertError(await running.anonymousCall(method, path), 401, "unauthenticated", /log in/);
  }
});

test("a forged request from another website is refused on the new routes, and nothing happens", async () => {
  const { id, devId } = await goa();
  const forged = { headers: { Origin: "https://evil.example" } };
  const attempts = [
    ["POST", `/groups/${id}/leave`],
    ["POST", `/groups/${id}/members/${devId}/remove`],
    ["POST", `/groups/${id}/members/${devId}/add-back`],
    ["POST", `/groups/${id}/hide`],
    ["DELETE", `/groups/${id}`],
  ];
  for (const [method, path] of attempts) {
    const response = await asha.call(method, path, undefined, forged);
    assert.equal(response.status, 403, `${method} ${path}`);
    assert.equal(response.body.error.code, "forbidden");
  }
  const group = (await asha.call("GET", `/groups/${id}`)).body;
  assert.deepEqual(leftFlags(group), [false, false, false]);
});
