// Settlement endpoints and the full settle-up flow, over real HTTP against a real MongoDB.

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

test("POST /groups/:groupId/settlements: 201, a Location header and the settlement", async () => {
  const { group, ids } = await createGroupViaApi(call);
  const response = await call("POST", `/groups/${group.id}/settlements`, { fromMemberId: ids[1], toMemberId: ids[0], amountPaise: 2500 });

  assert.equal(response.status, 201);
  const settlement = response.body;
  assert.match(settlement.id, HEX_ID);
  assert.equal(response.headers.get("location"), `/settlements/${settlement.id}`);
  assert.equal(settlement.groupId, group.id);
  assert.equal(settlement.fromMemberId, ids[1]);
  assert.equal(settlement.toMemberId, ids[0]);
  assert.equal(settlement.amountPaise, 2500);
  assert.equal(settlement.voided, false);
  assert.doesNotMatch(response.text, /_id|__v/);
});

test("POST settlements: invalid input gives 400, unknown group 404", async () => {
  const { group, ids } = await createGroupViaApi(call);
  const path = `/groups/${group.id}/settlements`;
  const good = { fromMemberId: ids[1], toMemberId: ids[0], amountPaise: 100 };

  assertError(await call("POST", path, { ...good, toMemberId: ids[1] }), 400, "invalid_input", /cannot settle with themselves/);
  assertError(await call("POST", path, { ...good, amountPaise: 0 }), 400, "invalid_input", /greater than zero/);
  assertError(await call("POST", path, { ...good, amountPaise: 1.5 }), 400, "invalid_input", /amount must/);
  assertError(await call("POST", path, { ...good, amountPaise: "100" }), 400, "invalid_input", /amount must/);
  assertError(await call("POST", path, { ...good, fromMemberId: MISSING_ID }), 400, "invalid_input", /paying member/);
  assertError(await call("POST", path, { ...good, toMemberId: undefined }), 400, "invalid_input", /receiving member/);
  assertError(await call("POST", `/groups/${MISSING_ID}/settlements`, good), 404, "not_found", /no group/);
  assertError(await call("POST", "/groups/nope/settlements", good), 400, "invalid_input", /group id/);
});

test("GET /groups/:groupId/settlements lists newest first and honours includeVoided", async () => {
  const { group, ids } = await createGroupViaApi(call);
  const base = `/groups/${group.id}/settlements`;
  const first = (await call("POST", base, { fromMemberId: ids[1], toMemberId: ids[0], amountPaise: 100 })).body;
  const second = (await call("POST", base, { fromMemberId: ids[2], toMemberId: ids[0], amountPaise: 200 })).body;
  await call("POST", `/settlements/${first.id}/void`);

  const normal = await call("GET", base);
  assert.equal(normal.status, 200);
  assert.deepEqual(Object.keys(normal.body), ["settlements"]);
  assert.deepEqual(normal.body.settlements.map((item) => item.id), [second.id]);
  assert.deepEqual((await call("GET", `${base}?includeVoided=true`)).body.settlements.map((item) => item.id), [second.id, first.id]);
  assertError(await call("GET", `${base}?includeVoided=maybe`), 400, "invalid_input", /includeVoided/);
  assertError(await call("GET", `/groups/${MISSING_ID}/settlements`), 404, "not_found", /no group/);
});

test("GET settlements honours ?limit= and checks it", async () => {
  const { group, ids } = await createGroupViaApi(call);
  const base = `/groups/${group.id}/settlements`;
  for (const amountPaise of [100, 200, 300]) {
    await call("POST", base, { fromMemberId: ids[1], toMemberId: ids[0], amountPaise });
  }
  assert.equal((await call("GET", `${base}?limit=2`)).body.settlements.length, 2);
  const newestOnly = await call("GET", `${base}?limit=1`);
  assert.deepEqual(newestOnly.body.settlements.map((item) => item.amountPaise), [300]);
  assertError(await call("GET", `${base}?limit=0`), 400, "invalid_input", /limit must be a whole number from 1 to 200/);
  assertError(await call("GET", `${base}?limit=abc`), 400, "invalid_input", /limit must be a whole number$/);
});

test("POST /settlements/:settlementId/void: 200, then 409; unknown 404; malformed 400", async () => {
  const { group, ids } = await createGroupViaApi(call);
  const settlement = (await call("POST", `/groups/${group.id}/settlements`, { fromMemberId: ids[1], toMemberId: ids[0], amountPaise: 700 })).body;

  const voided = await call("POST", `/settlements/${settlement.id}/void`);
  assert.equal(voided.status, 200);
  assert.equal(voided.body.voided, true);
  assert.equal(voided.body.amountPaise, 700);

  assertError(await call("POST", `/settlements/${settlement.id}/void`), 409, "conflict", /already been voided/);
  assertError(await call("POST", `/settlements/${MISSING_ID}/void`), 404, "not_found", /no settlement/);
  assertError(await call("POST", "/settlements/nope/void"), 400, "invalid_input", /settlement id/);
});

test("ten simultaneous voids of one settlement over HTTP: exactly one 200", async () => {
  const { group, ids } = await createGroupViaApi(call);
  const settlement = (await call("POST", `/groups/${group.id}/settlements`, { fromMemberId: ids[1], toMemberId: ids[0], amountPaise: 100 })).body;
  const responses = await Promise.all(Array.from({ length: 10 }, () => call("POST", `/settlements/${settlement.id}/void`)));
  assert.equal(responses.filter((response) => response.status === 200).length, 1);
  assert.equal(responses.filter((response) => response.status === 409).length, 9);
});

test("the whole flow over HTTP: expenses, balances, suggested payments, settling up, a correction", async () => {
  const { group, ids } = await createGroupViaApi(call, "Flat");
  const [asha, bela, chirag] = ids;
  const base = `/groups/${group.id}`;
  const balances = async () => (await call("GET", `${base}/balances`)).body.balances.map((entry) => entry.balancePaise);

  // Asha pays 90.00 for everyone; Bela pays 10.00 for Asha and Bela
  await call("POST", `${base}/expenses`, { description: "Dinner", payerId: asha, totalPaise: 9000, shares: splitEqually(9000, ids) });
  await call("POST", `${base}/expenses`, { description: "Taxi", payerId: bela, totalPaise: 1000, shares: splitEqually(1000, [asha, bela]) });
  assert.deepEqual(await balances(), [5500, -2500, -3000]);

  const suggested = (await call("GET", `${base}/suggested-payments`)).body.payments;
  assert.deepEqual(suggested, [
    { fromMemberId: chirag, toMemberId: asha, amountPaise: 3000 },
    { fromMemberId: bela, toMemberId: asha, amountPaise: 2500 },
  ]);

  const recorded = [];
  for (const payment of suggested) {
    const response = await call("POST", `${base}/settlements`, payment);
    assert.equal(response.status, 201);
    recorded.push(response.body);
  }
  assert.deepEqual(await balances(), [0, 0, 0]);
  assert.deepEqual((await call("GET", `${base}/suggested-payments`)).body, { payments: [] });

  // Chirag's payment was recorded by mistake: void it and the debt returns
  await call("POST", `/settlements/${recorded[0].id}/void`);
  assert.deepEqual(await balances(), [3000, 0, -3000]);
  assert.deepEqual((await call("GET", `${base}/suggested-payments`)).body.payments, [
    { fromMemberId: chirag, toMemberId: asha, amountPaise: 3000 },
  ]);
});
