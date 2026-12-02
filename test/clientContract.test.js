// The web client's API wrapper and form logic, run against the real server and a real MongoDB.
// Neither of those client files uses React, so this needs no browser and no client dependencies.
// It checks that what the client sends is what the server accepts, and that the server's
// errors come back the way the client expects.

import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";

import { startApiTest, stopApiTest, emptyAllCollections } from "./apiHarness.js";
import { createApiClient, ApiError } from "../client/src/api/client.js";
import { emptyExpenseForm, buildExpensePayload, formFromDraft, formFromExpense, emptySettlementForm, buildSettlementPayload } from "../client/src/lib/forms.js";
import { splitEqually } from "../src/splits.js";
import { makeRandom } from "./prng.js";
import { createCookieJar } from "./cookieJar.js";
import { TEST_PASSWORD } from "./apiHarness.js";

let running;
let api;

before(async () => {
  running = await startApiTest();
  // the client, logged in as the default user: its requests carry the session cookie, as in a browser
  api = createApiClient({ baseUrl: running.baseUrl, fetchImpl: running.jar.fetch });
}, { timeout: 600000 });

afterEach(async () => {
  await emptyAllCollections();
});

after(async () => {
  await stopApiTest(running);
});

async function newGroup() {
  // the logged-in user ("Asha") is the first member; the others are named
  const group = await api.createGroup("Contract", ["Bela", "Chirag"]);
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

// ---------- accounts (the client's wrapper with a cookie jar, like a browser) ----------

// A client with its own cookie jar: it keeps the session cookie the server sets.
function newBrowser() {
  const jar = createCookieJar();
  return { api: createApiClient({ baseUrl: running.baseUrl, fetchImpl: jar.fetch }), jar };
}

test("register, getMe, logout, login: the whole account cycle through the client", async () => {
  const { api: browser, jar } = newBrowser();

  await assert.rejects(browser.getMe(), (error) => error instanceof ApiError && error.status === 401 && error.code === "unauthenticated");

  const user = await browser.register({ email: "dina@example.com", displayName: "Dina", password: TEST_PASSWORD });
  assert.equal(user.email, "dina@example.com");
  assert.equal(jar.cookies.has("sid"), true, "registering logs in: the cookie is kept");
  assert.deepEqual(await browser.getMe(), user);

  await browser.logout();
  assert.equal(jar.cookies.has("sid"), false);
  await assert.rejects(browser.getMe(), (error) => error.status === 401);

  assert.deepEqual(await browser.login("DINA@example.com", TEST_PASSWORD), user);
  assert.deepEqual(await browser.getMe(), user);
});

test("login errors reach the client as ApiErrors: wrong password 401, short password 400, duplicate 409", async () => {
  const { api: browser } = newBrowser();
  await browser.register({ email: "eve@example.com", displayName: "Eve", password: TEST_PASSWORD });

  const { api: another } = newBrowser();
  await assert.rejects(another.login("eve@example.com", "wrong password!!"), (error) => error.status === 401 && /incorrect/.test(error.message));
  await assert.rejects(another.register({ email: "x@example.com", displayName: "X", password: "short" }), (error) => error.status === 400 && error.code === "invalid_input");
  await assert.rejects(another.register({ email: "EVE@example.com", displayName: "Other", password: TEST_PASSWORD }), (error) => error.status === 409 && error.code === "conflict");
});

test("a client without a login cannot use the data routes: every call is an ApiError with status 401", async () => {
  const { api: stranger } = newBrowser();
  await assert.rejects(stranger.listGroups(), (error) => error instanceof ApiError && error.status === 401);
  await assert.rejects(stranger.createGroup("G", []), (error) => error.status === 401);
  await assert.rejects(stranger.getBalances("0123456789abcdef01234567"), (error) => error.status === 401);
});

test("two people through the client: groups are private until a person is added by email, then shared", async () => {
  const { api: asha } = newBrowser();
  const { api: bela } = newBrowser();
  await asha.register({ email: "asha.c@example.com", displayName: "Asha", password: TEST_PASSWORD });
  await bela.register({ email: "bela.c@example.com", displayName: "Bela", password: TEST_PASSWORD });

  const group = await asha.createGroup("Contract trip", ["Dev"]);
  assert.deepEqual(group.members.map((member) => member.name), ["Asha", "Dev"]);
  assert.deepEqual(await bela.listGroups(), []);
  await assert.rejects(bela.getGroup(group.id), (error) => error.status === 404 && error.code === "not_found");

  const withBela = await asha.addMemberByEmail(group.id, "bela.c@example.com");
  assert.deepEqual(withBela.members.map((member) => member.name), ["Asha", "Dev", "Bela"]);
  assert.deepEqual((await bela.listGroups()).map((g) => g.id), [group.id]);

  const ids = withBela.members.map((member) => member.id);
  const expense = await bela.createExpense(group.id, { description: "Taxi", payerId: ids[2], totalPaise: 600, shares: splitEqually(600, ids) });
  assert.equal((await asha.getExpense(expense.id)).description, "Taxi");

  await assert.rejects(asha.addMemberByEmail(group.id, "nobody@example.com"), (error) => error.status === 404 && /nobody has registered/.test(error.message));
});

test("the client's logout ends the session on the server: a copied cookie no longer works", async () => {
  const { api: browser, jar } = newBrowser();
  await browser.register({ email: "copy@example.com", displayName: "Copy", password: TEST_PASSWORD });
  const copiedCookie = jar.cookies.get("sid");
  await browser.logout();

  const thief = createApiClient({
    baseUrl: running.baseUrl,
    fetchImpl: (url, options) => fetch(url, { ...options, headers: { ...options.headers, Cookie: `sid=${copiedCookie}` } }),
  });
  await assert.rejects(thief.getMe(), (error) => error.status === 401);
});

test("the group lifecycle through the client: leave, read-only, remove, add back, take off the list, delete", async () => {
  const { api: asha } = newBrowser();
  const { api: bela } = newBrowser();
  await asha.register({ email: "asha.l@example.com", displayName: "Asha", password: TEST_PASSWORD });
  await bela.register({ email: "bela.l@example.com", displayName: "Bela", password: TEST_PASSWORD });

  const group = await asha.createGroup("Lifecycle trip", ["Dev"]);
  const withBela = await asha.addMemberByEmail(group.id, "bela.l@example.com");
  const [ashaId, devId, belaId] = withBela.members.map((member) => member.id);
  await asha.createExpense(group.id, { description: "Dinner", payerId: ashaId, totalPaise: 900, shares: splitEqually(900, [ashaId, belaId]) });

  // Bela owes money, so she cannot leave; after paying she can
  await assert.rejects(bela.leaveGroup(group.id), (error) => error.status === 409 && /not settled up/.test(error.message));
  await bela.recordSettlement(group.id, { fromMemberId: belaId, toMemberId: ashaId, amountPaise: 450 });
  const afterLeaving = await bela.leaveGroup(group.id);
  assert.deepEqual(afterLeaving.members.map((member) => member.left), [false, false, true]);

  // she can read the group but not change it
  assert.equal((await bela.getGroup(group.id)).name, "Lifecycle trip");
  assert.equal((await bela.listExpenses(group.id)).length, 1);
  await assert.rejects(bela.createExpense(group.id, { description: "x", payerId: ashaId, totalPaise: 100, shares: splitEqually(100, [ashaId]) }), (error) => error.status === 403);

  // the leader removes Dev, adds him back, and cannot be removed or leave
  assert.equal((await asha.removeMember(group.id, devId)).members[1].left, true);
  assert.equal((await asha.addBackMember(group.id, devId)).members[1].left, false);
  await assert.rejects(asha.removeMember(group.id, ashaId), (error) => error.status === 403);
  await assert.rejects(asha.leaveGroup(group.id), (error) => error.status === 403);

  // Bela takes the group off her list; it stays for Asha
  assert.deepEqual(await bela.hideGroup(group.id), { hidden: true });
  assert.deepEqual(await bela.listGroups(), []);
  await assert.rejects(bela.getGroup(group.id), (error) => error.status === 404);
  assert.deepEqual((await asha.listGroups()).map((g) => g.id), [group.id]);

  // the leader deletes the group
  assert.deepEqual(await asha.deleteGroup(group.id), { deleted: true });
  assert.deepEqual(await asha.listGroups(), []);
  await assert.rejects(asha.getGroup(group.id), (error) => error.status === 404);
});

test("suggestions through the client, with no model set up: a category and a draft, and the draft's form is accepted by the server", async () => {
  const { api } = newBrowser();
  await api.register({ email: "suggest@example.com", displayName: "Suri", password: TEST_PASSWORD });
  const group = await api.createGroup("Suggestions", ["Bela", "Chirag"]);
  const ids = group.members.map((member) => member.id);

  assert.deepEqual(await api.suggestCategory(group.id, "Uber to airport"), { category: "Travel", source: "fallback" });

  const draft = await api.draftExpense(group.id, "Dinner 1,250.50 with Bela");
  assert.equal(draft.source, "fallback");
  assert.equal(draft.amountText, "1250.50");
  assert.deepEqual(draft.participantIds, [ids[0], ids[1]]);

  // what the form does with the draft, then what the server says to it
  const built = buildExpensePayload(formFromDraft(draft, group.members), group.members);
  assert.equal(built.ok, true);
  const saved = await api.createExpense(group.id, built.payload);
  assert.equal(saved.category, "Food");
  assert.equal(saved.totalPaise, 125050);
  assert.equal(saved.shares.reduce((sum, share) => sum + share.amountPaise, 0), 125050);

  await assert.rejects(api.draftExpense(group.id, ""), (error) => error.status === 400 && error.code === "invalid_input");
  await assert.rejects(api.suggestCategory(group.id, "x".repeat(101)), (error) => error.status === 400);
});
