// Who may see and change what: groups, expenses and settlements belong to their members, and
// nobody else can reach them. Tested over real HTTP against a real MongoDB.
//
// The cast: Asha (the default logged-in user, who creates the group), Bela (a registered user who is
// added to it later), and Carol (a registered user who is not a member).

import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";

import { startApiTest, stopApiTest, emptyAllCollections, createGroupViaApi } from "./apiHarness.js";

const MISSING_ID = "0123456789abcdef01234567";

let running;
let asha; // the default user: running.call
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

// Asha's group with a dinner, a settlement and Bela added as a registered member.
async function ashasGroup({ addBela = false } = {}) {
  const { group, ids } = await createGroupViaApi(asha.call, "Goa", ["Dev"]); // members: Asha, Dev
  let current = group;
  if (addBela) {
    const added = await asha.call("POST", `/groups/${group.id}/members`, { email: bela.email });
    assert.equal(added.status, 201, added.text);
    current = added.body;
  }
  const memberIds = current.members.map((member) => member.id);
  const expense = await asha.call("POST", `/groups/${group.id}/expenses`, {
    description: "Dinner",
    payerId: memberIds[0],
    totalPaise: 9000,
    shares: [{ memberId: memberIds[0], amountPaise: 4500 }, { memberId: memberIds[1], amountPaise: 4500 }],
  });
  assert.equal(expense.status, 201, expense.text);
  const settlement = await asha.call("POST", `/groups/${group.id}/settlements`, { fromMemberId: memberIds[1], toMemberId: memberIds[0], amountPaise: 1000 });
  assert.equal(settlement.status, 201, settlement.text);
  return { group: current, ids: memberIds, expense: expense.body, settlement: settlement.body };
}

// ---------- listing ----------

test("everyone sees only their own groups", async () => {
  const ashas = (await createGroupViaApi(asha.call, "Asha's")).group;
  const belas = (await createGroupViaApi(bela.call, "Bela's", ["Eve"])).group;
  const shared = (await createGroupViaApi(asha.call, "Shared", ["Dev"])).group;
  await asha.call("POST", `/groups/${shared.id}/members`, { email: bela.email });

  const idsOf = async (who) => (await who.call("GET", "/groups")).body.groups.map((group) => group.id);
  assert.deepEqual(await idsOf(asha), [shared.id, ashas.id]);
  assert.deepEqual(await idsOf(bela), [shared.id, belas.id]);
  assert.deepEqual(await idsOf(carol), []);
});

test("a person added only by name sees nothing: a name is not an account", async () => {
  const { group } = await createGroupViaApi(asha.call, "G", ["Carol"]); // a member called Carol, but not Carol's account
  assert.deepEqual((await carol.call("GET", "/groups")).body.groups, []);
  assertError(await carol.call("GET", `/groups/${group.id}`), 404, "not_found", /no group with id/);
});

// ---------- a non-member reaches nothing ----------

test("a non-member gets 'not found' for the group and every part of it, exactly as if it did not exist", async () => {
  const { group, expense, settlement } = await ashasGroup();
  const g = group.id;
  const requests = [
    ["GET", `/groups/${g}`, undefined, /no group with id/],
    ["GET", `/groups/${g}/balances`, undefined, /no group with id/],
    ["GET", `/groups/${g}/suggested-payments`, undefined, /no group with id/],
    ["GET", `/groups/${g}/expenses`, undefined, /no group with id/],
    ["POST", `/groups/${g}/expenses`, { description: "x", payerId: group.members[0].id, totalPaise: 100, shares: [{ memberId: group.members[0].id, amountPaise: 100 }] }, /no group with id/],
    ["GET", `/groups/${g}/settlements`, undefined, /no group with id/],
    ["POST", `/groups/${g}/settlements`, { fromMemberId: group.members[0].id, toMemberId: group.members[1].id, amountPaise: 100 }, /no group with id/],
    ["POST", `/groups/${g}/members`, { name: "Intruder" }, /no group with id/],
    ["POST", `/groups/${g}/members`, { email: carol.email }, /no group with id/],
    ["GET", `/expenses/${expense.id}`, undefined, /no expense with id/],
    ["PUT", `/expenses/${expense.id}`, { ...expense, description: "hijacked", expectedVersion: 1 }, /no expense with id/],
    ["POST", `/expenses/${expense.id}/void`, { expectedVersion: 1 }, /no expense with id/],
    ["POST", `/settlements/${settlement.id}/void`, {}, /no settlement with id/],
  ];
  for (const [method, path, body, pattern] of requests) {
    assertError(await carol.call(method, path, body), 404, "not_found", pattern);
  }
});

test("a non-member's refused requests change nothing", async () => {
  const { group, expense, settlement } = await ashasGroup();
  await carol.call("POST", `/groups/${group.id}/members`, { name: "Intruder" });
  await carol.call("PUT", `/expenses/${expense.id}`, { ...expense, description: "hijacked", expectedVersion: 1 });
  await carol.call("POST", `/expenses/${expense.id}/void`, { expectedVersion: 1 });
  await carol.call("POST", `/settlements/${settlement.id}/void`, {});
  await carol.call("POST", `/groups/${group.id}/expenses`, { description: "x", payerId: group.members[0].id, totalPaise: 100, shares: [{ memberId: group.members[0].id, amountPaise: 100 }] });

  const after = await asha.call("GET", `/groups/${group.id}`);
  assert.deepEqual(after.body.members.map((member) => member.name), ["Asha", "Dev"]);
  const expenses = (await asha.call("GET", `/groups/${group.id}/expenses`)).body.expenses;
  assert.equal(expenses.length, 1);
  assert.equal(expenses[0].description, "Dinner");
  assert.equal(expenses[0].version, 1);
  assert.equal(expenses[0].voided, false);
  assert.equal((await asha.call("GET", `/groups/${group.id}/settlements`)).body.settlements[0].voided, false);
});

test("the answer for a group that exists but is not yours is the same as for one that does not exist", async () => {
  const { group } = await ashasGroup();
  const exists = await carol.call("GET", `/groups/${group.id}`);
  const missing = await carol.call("GET", `/groups/${MISSING_ID}`);
  assert.equal(exists.status, missing.status);
  assert.equal(exists.body.error.code, missing.body.error.code);
  assert.equal(exists.body.error.message.replace(group.id, "ID"), missing.body.error.message.replace(MISSING_ID, "ID"));
});

test("the same holds for expenses and settlements that exist but are not yours", async () => {
  const { expense, settlement } = await ashasGroup();
  for (const [path, kind] of [[`/expenses/${expense.id}`, "expense"], [`/expenses/${MISSING_ID}`, "expense"]]) {
    const response = await carol.call("GET", path);
    assert.equal(response.status, 404);
    assert.equal(response.body.error.message.replace(/[0-9a-f]{24}/, "ID"), `no ${kind} with id ID`);
  }
  const real = await carol.call("POST", `/settlements/${settlement.id}/void`, {});
  const missing = await carol.call("POST", `/settlements/${MISSING_ID}/void`, {});
  assert.equal(real.status, missing.status);
  assert.equal(real.body.error.message.replace(/[0-9a-f]{24}/, "ID"), missing.body.error.message.replace(/[0-9a-f]{24}/, "ID"));
});

test("an unreadable id is 400 for everybody, member or not (it says nothing about what exists)", async () => {
  assertError(await carol.call("GET", "/groups/not-an-id"), 400, "invalid_input", /24-character hex/);
  assertError(await carol.call("GET", "/expenses/not-an-id"), 400, "invalid_input", /24-character hex/);
  assertError(await carol.call("POST", "/settlements/not-an-id/void", {}), 400, "invalid_input", /24-character hex/);
});

// ---------- mixing groups up ----------

test("a member of one group cannot use that group's rights on another group's expense or settlement", async () => {
  const mine = await ashasGroup();
  const belasGroup = (await createGroupViaApi(bela.call, "Bela's own", ["Eve"])).group;
  // Bela is a member of her own group only: Asha's ids are out of reach even though Bela is a valid user
  assertError(await bela.call("GET", `/expenses/${mine.expense.id}`), 404, "not_found", /no expense/);
  assertError(await bela.call("POST", `/settlements/${mine.settlement.id}/void`, {}), 404, "not_found", /no settlement/);
  assertError(await bela.call("GET", `/groups/${mine.group.id}/balances`), 404, "not_found", /no group/);
  assert.equal((await bela.call("GET", `/groups/${belasGroup.id}/balances`)).status, 200);
});

test("an expense cannot be created in your group with a member of someone else's group", async () => {
  const mine = await ashasGroup();
  const belasGroup = (await createGroupViaApi(bela.call, "Bela's own", ["Eve"])).group;
  const foreignMember = belasGroup.members[1].id;
  const response = await asha.call("POST", `/groups/${mine.group.id}/expenses`, {
    description: "Sneaky",
    payerId: mine.ids[0],
    totalPaise: 100,
    shares: [{ memberId: mine.ids[0], amountPaise: 50 }, { memberId: foreignMember, amountPaise: 50 }],
  });
  assertError(response, 400, "invalid_input", /not a member of the group/);
});

// ---------- members can use everything ----------

test("a registered member who was added by email can see and change the group like its creator", async () => {
  const { group, ids } = await ashasGroup({ addBela: true });
  assert.equal((await bela.call("GET", `/groups/${group.id}`)).status, 200);
  assert.deepEqual((await bela.call("GET", "/groups")).body.groups.map((g) => g.id), [group.id]);

  const expense = await bela.call("POST", `/groups/${group.id}/expenses`, {
    description: "Bela's coffee",
    payerId: ids[2],
    totalPaise: 600,
    shares: [{ memberId: ids[0], amountPaise: 300 }, { memberId: ids[2], amountPaise: 300 }],
  });
  assert.equal(expense.status, 201, expense.text);
  assert.equal((await asha.call("GET", `/expenses/${expense.body.id}`)).status, 200, "the creator sees Bela's expense");
  assert.equal((await bela.call("PUT", `/expenses/${expense.body.id}`, { ...expense.body, description: "Coffee", expectedVersion: 1 })).status, 200);
  assert.equal((await bela.call("POST", `/expenses/${expense.body.id}/void`, { expectedVersion: 2 })).status, 200);
  assert.equal((await bela.call("GET", `/groups/${group.id}/balances`)).status, 200);
  assert.equal((await bela.call("GET", `/groups/${group.id}/suggested-payments`)).status, 200);
  assert.equal((await bela.call("GET", `/groups/${group.id}/settlements`)).status, 200);
});

test("a member can add other people to the group; the added person is a member from then on", async () => {
  const { group } = await ashasGroup({ addBela: true });
  const response = await bela.call("POST", `/groups/${group.id}/members`, { email: carol.email });
  assert.equal(response.status, 201, response.text);
  assert.equal((await carol.call("GET", `/groups/${group.id}`)).status, 200);
});

// ---------- adding people by name or email ----------

test("adding by email: the person's account is linked; their display name is used; the response shows the link", async () => {
  const { group } = await ashasGroup();
  const response = await asha.call("POST", `/groups/${group.id}/members`, { email: ` ${bela.email.toUpperCase()} ` });
  assert.equal(response.status, 201, response.text);
  const added = response.body.members[response.body.members.length - 1];
  assert.equal(added.name, "Bela");
  assert.equal(added.userId, bela.user.id);
});

test("adding by email: an address nobody registered is 404; both or neither of name and email is 400; a person twice is 409", async () => {
  const { group } = await ashasGroup({ addBela: true });
  assertError(await asha.call("POST", `/groups/${group.id}/members`, { email: "nobody@example.com" }), 404, "not_found", /nobody has registered/);
  assertError(await asha.call("POST", `/groups/${group.id}/members`, { email: "x@example.com", name: "X" }), 400, "invalid_input", /either a name or an email/);
  assertError(await asha.call("POST", `/groups/${group.id}/members`, {}), 400, "invalid_input", /either a name or an email/);
  assertError(await asha.call("POST", `/groups/${group.id}/members`, { email: "not an email" }), 400, "invalid_input", /name@example\.com/);
  assertError(await asha.call("POST", `/groups/${group.id}/members`, { email: bela.email }), 409, "conflict", /already a member/);
});

test("adding by email: a display name that a member already has is a clear 409", async () => {
  const { group } = await createGroupViaApi(asha.call, "G", ["Bela"]); // a member who is only a name, called Bela
  assertError(await asha.call("POST", `/groups/${group.id}/members`, { email: bela.email }), 409, "conflict", /already has a member named "Bela"/);
});

test("adding by email does not tell a stranger which addresses are registered: a non-member gets 404 for the group first", async () => {
  const { group } = await ashasGroup();
  const registered = await carol.call("POST", `/groups/${group.id}/members`, { email: bela.email });
  const unregistered = await carol.call("POST", `/groups/${group.id}/members`, { email: "nobody@example.com" });
  assert.equal(registered.status, 404);
  assert.equal(unregistered.status, 404);
  assert.equal(registered.body.error.message, unregistered.body.error.message);
});

test("ten simultaneous requests to add the same registered user by email: exactly one 201, nine 409", async () => {
  const { group } = await ashasGroup();
  const responses = await Promise.all(Array.from({ length: 10 }, () => asha.call("POST", `/groups/${group.id}/members`, { email: bela.email })));
  assert.equal(responses.filter((response) => response.status === 201).length, 1);
  assert.equal(responses.filter((response) => response.status === 409).length, 9);
});

// ---------- the creator comes from the login, never from the request ----------

test("a group's creator is always the logged-in user, even if the body names someone else", async () => {
  const response = await bela.call("POST", "/groups", { name: "G", memberNames: ["Eve"], createdBy: asha.user.id, members: [{ name: "Asha", userId: asha.user.id }] });
  assert.equal(response.status, 201);
  assert.equal(response.body.createdBy, bela.user.id);
  assert.deepEqual(response.body.members.map((member) => member.userId), [bela.user.id, null]);
  assert.deepEqual((await asha.call("GET", "/groups")).body.groups, [], "nothing was added to Asha's list");
});

// ---------- fuzz: no request without access ever gets through ----------

test("a stranger's requests, with random bodies, on every body-taking route, never succeed and never produce a 500", async () => {
  const { group, expense, settlement } = await ashasGroup();
  const routes = [
    ["POST", `/groups/${group.id}/members`],
    ["POST", `/groups/${group.id}/expenses`],
    ["PUT", `/expenses/${expense.id}`],
    ["POST", `/expenses/${expense.id}/void`],
    ["POST", `/groups/${group.id}/settlements`],
    ["POST", `/settlements/${settlement.id}/void`],
  ];
  const bodies = [{}, { name: "x" }, { email: asha.user.email }, { expectedVersion: 1 }, { description: "d", payerId: group.members[0].id, totalPaise: 1, shares: [], expectedVersion: 1 }, { fromMemberId: "x", toMemberId: "y", amountPaise: 1 }];
  for (const [method, path] of routes) {
    for (const body of bodies) {
      const response = await carol.call(method, path, body);
      assert.ok(response.status === 404 || response.status === 400, `${method} ${path} ${JSON.stringify(body)} -> ${response.status}`);
    }
  }
  const unchanged = await asha.call("GET", `/groups/${group.id}`);
  assert.equal(unchanged.body.members.length, 2);
});
