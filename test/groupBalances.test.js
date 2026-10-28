// Runs against a real MongoDB server started for this file (see dbHarness.js).

import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";

import { startTestDatabase, stopTestDatabase, emptyAllCollections } from "./dbHarness.js";
import { createGroup } from "../src/db/groupRepository.js";
import { createExpense, updateExpense, voidExpense } from "../src/db/expenseRepository.js";
import { recordSettlement, voidSettlement } from "../src/db/settlementRepository.js";
import { getGroupBalances, getSuggestedPayments } from "../src/db/groupBalances.js";
import { calculateNetBalances } from "../src/balances.js";
import { splitEqually } from "../src/splits.js";
import { AppError, ErrorCode } from "../src/errors.js";
import { makeRandom } from "./prng.js";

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

async function makeGroup() {
  const group = await createGroup("Flat", ["Asha", "Bela", "Chirag"]);
  const [asha, bela, chirag] = group.members.map((member) => member.id);
  return { group, asha, bela, chirag };
}

function equalExpense(payerId, memberIds, totalPaise, description = "item") {
  return { description, payerId, totalPaise, shares: splitEqually(totalPaise, memberIds) };
}

function amounts(balances) {
  return balances.map((entry) => entry.balancePaise);
}

function sum(numbers) {
  let total = 0;
  for (const number of numbers) total += number;
  return total;
}

test("a group with no expenses has every balance at zero, in member order", async () => {
  const { group, asha, bela, chirag } = await makeGroup();
  const balances = await getGroupBalances(group.id);
  assert.deepEqual(balances, [
    { memberId: asha, balancePaise: 0 },
    { memberId: bela, balancePaise: 0 },
    { memberId: chirag, balancePaise: 0 },
  ]);
  assert.deepEqual(await getSuggestedPayments(group.id), []);
});

test("balances come from the stored expenses", async () => {
  const { group, asha, bela, chirag } = await makeGroup();
  await createExpense(group.id, equalExpense(asha, [asha, bela, chirag], 9000));
  await createExpense(group.id, equalExpense(bela, [asha, bela], 1000));
  assert.deepEqual(amounts(await getGroupBalances(group.id)), [5500, -2500, -3000]);
});

test("suggested payments settle the group, and recording them as settlements brings every balance to zero", async () => {
  const { group, asha, bela, chirag } = await makeGroup();
  await createExpense(group.id, equalExpense(asha, [asha, bela, chirag], 9000));
  await createExpense(group.id, equalExpense(bela, [asha, bela], 1000));

  const payments = await getSuggestedPayments(group.id);
  assert.deepEqual(payments, [
    { fromMemberId: chirag, toMemberId: asha, amountPaise: 3000 },
    { fromMemberId: bela, toMemberId: asha, amountPaise: 2500 },
  ]);

  for (const payment of payments) {
    await recordSettlement(group.id, payment);
  }
  assert.deepEqual(amounts(await getGroupBalances(group.id)), [0, 0, 0]);
  assert.deepEqual(await getSuggestedPayments(group.id), []);
});

test("a partial settlement changes the balances by exactly that payment", async () => {
  const { group, asha, bela, chirag } = await makeGroup();
  await createExpense(group.id, equalExpense(asha, [asha, bela, chirag], 9000));
  await recordSettlement(group.id, { fromMemberId: bela, toMemberId: asha, amountPaise: 1000 });
  assert.deepEqual(amounts(await getGroupBalances(group.id)), [5000, -2000, -3000]);
});

test("a voided expense no longer counts", async () => {
  const { group, asha, bela, chirag } = await makeGroup();
  await createExpense(group.id, equalExpense(asha, [asha, bela], 1000));
  const dropped = await createExpense(group.id, equalExpense(chirag, [asha, bela, chirag], 9000));
  assert.deepEqual(amounts(await getGroupBalances(group.id)), [-2500, -3500, 6000]);

  await voidExpense(dropped.id, 1);
  assert.deepEqual(amounts(await getGroupBalances(group.id)), [500, -500, 0]);
});

test("a voided settlement no longer counts", async () => {
  const { group, asha, bela } = await makeGroup();
  await createExpense(group.id, equalExpense(asha, [asha, bela], 1000));
  const settlement = await recordSettlement(group.id, { fromMemberId: bela, toMemberId: asha, amountPaise: 500 });
  assert.deepEqual(amounts(await getGroupBalances(group.id)), [0, 0, 0]);
  await voidSettlement(settlement.id);
  assert.deepEqual(amounts(await getGroupBalances(group.id)), [500, -500, 0]);
});

test("editing an expense changes the balances to match the new content only", async () => {
  const { group, asha, bela, chirag } = await makeGroup();
  const expense = await createExpense(group.id, equalExpense(asha, [asha, bela], 1000));
  assert.deepEqual(amounts(await getGroupBalances(group.id)), [500, -500, 0]);

  await updateExpense(expense.id, 1, equalExpense(bela, [asha, bela, chirag], 3000));
  assert.deepEqual(amounts(await getGroupBalances(group.id)), [-1000, 2000, -1000]);
});

test("balances only include the group asked for", async () => {
  const one = await makeGroup();
  const two = await makeGroup();
  await createExpense(one.group.id, equalExpense(one.asha, [one.asha, one.bela], 1000));
  assert.deepEqual(amounts(await getGroupBalances(two.group.id)), [0, 0, 0]);
});

test("getGroupBalances and getSuggestedPayments check the group id", async () => {
  for (const action of [getGroupBalances, getSuggestedPayments]) {
    await assert.rejects(action("nope"), (error) => error instanceof AppError && error.code === ErrorCode.INVALID_INPUT);
    await assert.rejects(action(MISSING_ID), (error) => error instanceof AppError && error.code === ErrorCode.NOT_FOUND);
  }
});

test("random activity: the stored balances match an independent in-memory model and always add up to zero (seeded)", async () => {
  const random = makeRandom(60606);
  for (let run = 0; run < 25; run++) {
    const memberCount = random.nextInt(2, 6);
    const names = [];
    for (let number = 1; number <= memberCount; number++) names.push(`member ${number}`);
    const group = await createGroup(`group ${run}`, names);
    const ids = group.members.map((member) => member.id);

    // The in-memory model: the expenses and settlements that currently count.
    const live = new Map(); // key -> { kind, id, version, item }
    let nextKey = 0;

    const steps = random.nextInt(5, 25);
    for (let step = 0; step < steps; step++) {
      const choice = random.nextInt(0, 9);
      const keys = [...live.keys()];

      if (choice <= 3 || keys.length === 0) {
        // new expense
        const payerId = ids[random.nextInt(0, memberCount - 1)];
        let participants = ids.filter(() => random.nextInt(0, 1) === 1);
        if (participants.length === 0) participants = [ids[0]];
        const input = equalExpense(payerId, participants, random.nextInt(1, 300000));
        const stored = await createExpense(group.id, input);
        live.set(nextKey++, { kind: "expense", id: stored.id, version: stored.version, item: input });
      } else if (choice === 4) {
        // new settlement
        const from = random.nextInt(0, memberCount - 1);
        let to = random.nextInt(0, memberCount - 1);
        if (to === from) to = (to + 1) % memberCount;
        const amountPaise = random.nextInt(1, 100000);
        const stored = await recordSettlement(group.id, { fromMemberId: ids[from], toMemberId: ids[to], amountPaise });
        live.set(nextKey++, {
          kind: "settlement",
          id: stored.id,
          item: { payerId: ids[from], totalPaise: amountPaise, shares: [{ memberId: ids[to], amountPaise }] },
        });
      } else {
        const key = keys[random.nextInt(0, keys.length - 1)];
        const entry = live.get(key);
        if (entry.kind === "settlement") {
          await voidSettlement(entry.id);
          live.delete(key);
        } else if (choice <= 7) {
          // edit an expense
          const payerId = ids[random.nextInt(0, memberCount - 1)];
          const input = equalExpense(payerId, ids, random.nextInt(1, 300000));
          const stored = await updateExpense(entry.id, entry.version, input);
          entry.version = stored.version;
          entry.item = input;
        } else {
          await voidExpense(entry.id, entry.version);
          live.delete(key);
        }
      }
    }

    const expected = calculateNetBalances(ids, [...live.values()].map((entry) => entry.item));
    const actual = await getGroupBalances(group.id);
    assert.deepEqual(actual, expected, `run ${run}`);
    assert.equal(sum(amounts(actual)), 0, `run ${run}: balances must add up to zero`);

    // and settling exactly as suggested leaves everyone at zero
    for (const payment of await getSuggestedPayments(group.id)) {
      await recordSettlement(group.id, payment);
    }
    assert.deepEqual(amounts(await getGroupBalances(group.id)), new Array(memberCount).fill(0), `run ${run}: settled`);
  }
});
