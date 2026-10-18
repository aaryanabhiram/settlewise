import { test } from "node:test";
import assert from "node:assert/strict";

import { simplifyDebts } from "../src/simplify.js";
import { calculateNetBalances } from "../src/balances.js";
import { splitEqually } from "../src/splits.js";
import { minimumNumberOfPayments } from "./optimalCount.js";
import { makeRandom } from "./prng.js";

const MAX_SAFE = Number.MAX_SAFE_INTEGER;

// ---------- helpers ----------

// balancesFrom([6000, -3000, -3000]) -> members m0, m1, m2
function balancesFrom(amounts) {
  return amounts.map((balancePaise, index) => ({ memberId: `m${index}`, balancePaise }));
}

function pay(fromMemberId, toMemberId, amountPaise) {
  return { fromMemberId, toMemberId, amountPaise };
}

// Applies payments to balances and returns the new balances as {memberId: paise}.
// A payer's balance goes up (they owe less); the receiver's goes down (they are owed less).
function balancesAfterPayments(balances, payments) {
  const after = new Map();
  for (const entry of balances) {
    after.set(entry.memberId, entry.balancePaise);
  }
  for (const payment of payments) {
    after.set(payment.fromMemberId, after.get(payment.fromMemberId) + payment.amountPaise);
    after.set(payment.toMemberId, after.get(payment.toMemberId) - payment.amountPaise);
  }
  return after;
}

function assertEverythingSettled(balances, payments, label = "") {
  for (const [memberId, balance] of balancesAfterPayments(balances, payments)) {
    assert.equal(balance, 0, `${label} ${memberId} not settled`);
  }
}

function countNonZero(balances) {
  return balances.filter((entry) => entry.balancePaise !== 0).length;
}

function deepFreeze(value) {
  if (value !== null && typeof value === "object") {
    for (const inner of Object.values(value)) {
      deepFreeze(inner);
    }
    Object.freeze(value);
  }
  return value;
}

// ---------- fixed cases ----------

test("the worked example: two members who owe the same person", () => {
  const balances = balancesFrom([6000, -3000, -3000]);
  assert.deepEqual(simplifyDebts(balances), [pay("m1", "m0", 3000), pay("m2", "m0", 3000)]);
});

test("one debtor, one creditor: a single payment", () => {
  assert.deepEqual(simplifyDebts(balancesFrom([-250, 250])), [pay("m0", "m1", 250)]);
});

test("a chain of debts collapses: the member in the middle drops out", () => {
  // a owes 10 to b and b owes 10 to c: the balances are a -10, b 0, c +10
  assert.deepEqual(simplifyDebts(balancesFrom([-10, 0, 10])), [pay("m0", "m2", 10)]);
});

test("everyone settled: no payments", () => {
  assert.deepEqual(simplifyDebts(balancesFrom([0, 0, 0])), []);
});

test("a single member with balance 0: no payments", () => {
  assert.deepEqual(simplifyDebts(balancesFrom([0])), []);
});

test("negative zero counts as settled", () => {
  assert.deepEqual(simplifyDebts(balancesFrom([-0, 0])), []);
});

test("the largest creditor is paired with the largest debtor first (exact sequence)", () => {
  // creditors: m2 3, m3 3, m4 5     debtors: m0 6, m1 5
  const payments = simplifyDebts(balancesFrom([-6, -5, 3, 3, 5]));
  assert.deepEqual(payments, [
    pay("m0", "m4", 5), // 6 vs 5 -> creditor m4 settled, m0 still owes 1
    pay("m1", "m2", 3), // 5 vs 3 (m2 before m3 on the tie) -> m2 settled, m1 owes 2
    pay("m1", "m3", 2), // 2 vs 3 -> m1 settled, m3 is owed 1
    pay("m0", "m3", 1), // 1 vs 1 -> both settled
  ]);
});

test("ties go to the member who comes first in the input", () => {
  // two equal debtors and two equal creditors
  const payments = simplifyDebts(balancesFrom([-5, -5, 5, 5]));
  assert.deepEqual(payments, [pay("m0", "m2", 5), pay("m1", "m3", 5)]);
});

test("the result is not always the smallest possible: 4 payments where 3 would do", () => {
  const balances = balancesFrom([-6, -5, 3, 3, 5]);
  assert.equal(simplifyDebts(balances).length, 4);
  // {3, 3, -6} settle among themselves with 2 payments and {5, -5} with 1.
  assert.equal(minimumNumberOfPayments([-6, -5, 3, 3, 5]), 3);
});

test("the same input always gives the same output", () => {
  const balances = balancesFrom([-7, 3, 4, -1, 1, 0, -3, 3]);
  assert.deepEqual(simplifyDebts(balances), simplifyDebts(balances));
});

test("balances are paired by amount, not by who comes first, apart from ties", () => {
  const payments = simplifyDebts(balancesFrom([1, -9, 9, -1]));
  // largest creditor m2 (9) with largest debtor m1 (9), then m0 (1) with m3 (1)
  assert.deepEqual(payments, [pay("m1", "m2", 9), pay("m3", "m0", 1)]);
});

test("no member both pays and receives", () => {
  const payments = simplifyDebts(balancesFrom([-6, -5, 3, 3, 5]));
  const payers = new Set(payments.map((payment) => payment.fromMemberId));
  for (const payment of payments) {
    assert.ok(!payers.has(payment.toMemberId));
  }
});

test("works at the largest safe amounts", () => {
  assert.deepEqual(simplifyDebts(balancesFrom([MAX_SAFE, -MAX_SAFE])), [pay("m1", "m0", MAX_SAFE)]);

  const balances = balancesFrom([MAX_SAFE, MAX_SAFE, -MAX_SAFE, -MAX_SAFE]);
  const payments = simplifyDebts(balances);
  assert.equal(payments.length, 2);
  assertEverythingSettled(balances, payments);
});

// ---------- input must not change ----------

test("does not change its input (frozen input would throw on any write)", () => {
  const balances = balancesFrom([-6, -5, 3, 3, 5]);
  const copy = JSON.parse(JSON.stringify(balances));
  deepFreeze(balances);
  simplifyDebts(balances);
  assert.deepEqual(balances, copy);
});

test("the result does not share objects with the input", () => {
  const balances = balancesFrom([-1, 1]);
  const payments = simplifyDebts(balances);
  payments[0].amountPaise = 999;
  assert.equal(balances[0].balancePaise, -1);
  assert.equal(balances[1].balancePaise, 1);
});

// ---------- invalid input ----------

test("rejects balances that are not a non-empty array", () => {
  for (const value of [undefined, null, [], "abc", {}]) {
    assert.throws(() => simplifyDebts(value), /non-empty array/);
  }
});

test("rejects entries that are not objects", () => {
  for (const bad of [null, undefined, 5, "a"]) {
    assert.throws(() => simplifyDebts([bad]), /each balance must be an object/);
  }
});

test("rejects bad or duplicate member ids", () => {
  assert.throws(() => simplifyDebts([{ memberId: "", balancePaise: 0 }]), /member id must be/);
  assert.throws(() => simplifyDebts([{ memberId: 7, balancePaise: 0 }]), /member id must be/);
  assert.throws(() => simplifyDebts([{ balancePaise: 0 }]), /member id must be/);
  assert.throws(
    () => simplifyDebts([{ memberId: "a", balancePaise: 5 }, { memberId: "a", balancePaise: -5 }]),
    /duplicate member id: "a"/
  );
});

test("rejects balances that are not safe integers", () => {
  for (const bad of [1.5, NaN, Infinity, -Infinity, "5", null, undefined, MAX_SAFE + 1, -(MAX_SAFE + 1)]) {
    assert.throws(
      () => simplifyDebts([{ memberId: "a", balancePaise: bad }, { memberId: "b", balancePaise: 0 }]),
      /balance of "a" must be a safe integer/,
      `rejecting ${String(bad)}`
    );
  }
});

test("rejects balances that do not add up to zero, and says by how much", () => {
  assert.throws(() => simplifyDebts(balancesFrom([100, -99])), /add up to zero, but they add up to 1 paise/);
  assert.throws(() => simplifyDebts(balancesFrom([100, -101])), /but they add up to -1 paise/);
  assert.throws(() => simplifyDebts(balancesFrom([5])), /add up to 5 paise/);
});

test("the zero-sum check is exact even where floating-point addition is not (BigInt)", () => {
  // Adding these six numbers with ordinary JavaScript numbers, one after another,
  // gives -2 instead of 0, because the partial sums leave the exact range.
  // A valid group must still be accepted, and an invalid one still rejected exactly.
  const valid = balancesFrom([MAX_SAFE, MAX_SAFE, MAX_SAFE, -MAX_SAFE, -MAX_SAFE, -MAX_SAFE]);
  const payments = simplifyDebts(valid);
  assertEverythingSettled(valid, payments);

  assert.throws(() => simplifyDebts(balancesFrom([MAX_SAFE, MAX_SAFE, -MAX_SAFE])), /add up to 9007199254740991 paise/);
});

// ---------- with the net-balance module ----------

test("end to end: expenses -> balances -> payments -> everyone settled", () => {
  const members = ["alice", "bob", "charlie"];
  const expenses = [
    { payerId: "alice", totalPaise: 9000, shares: splitEqually(9000, members) },
    { payerId: "bob", totalPaise: 1000, shares: splitEqually(1000, ["alice", "bob"]) },
  ];
  const balances = calculateNetBalances(members, expenses);
  const payments = simplifyDebts(balances);

  // Record each payment as an expense (the payer pays the receiver) and recalculate.
  const settlementExpenses = payments.map((payment) => ({
    payerId: payment.fromMemberId,
    totalPaise: payment.amountPaise,
    shares: [{ memberId: payment.toMemberId, amountPaise: payment.amountPaise }],
  }));
  const after = calculateNetBalances(members, [...expenses, ...settlementExpenses]);
  assert.deepEqual(after, members.map((memberId) => ({ memberId, balancePaise: 0 })));
});

// ---------- seeded random cases ----------

// Random balances that add up to zero: pick all but the last, the last cancels them.
function makeRandomBalances(random, maxCount, maxAmount) {
  const count = random.nextInt(1, maxCount);
  const amounts = [];
  let sum = 0;
  for (let index = 0; index < count - 1; index++) {
    const amount = random.nextInt(0, 3) === 0 ? 0 : random.nextInt(-maxAmount, maxAmount);
    amounts.push(amount);
    sum += amount;
  }
  amounts.push(0 - sum); // "0 - sum", not "-sum": when sum is 0 the latter would be -0
  return balancesFrom(amounts);
}

test("random balances: the payments settle everyone and respect the structural rules (seeded)", () => {
  const random = makeRandom(2024);
  for (let run = 0; run < 3000; run++) {
    const balances = makeRandomBalances(random, 12, 1000000);
    const payments = simplifyDebts(balances);
    const label = `run ${run}`;

    assertEverythingSettled(balances, payments, label);

    // at most (people with a non-zero balance - 1) payments
    const nonZero = countNonZero(balances);
    assert.ok(payments.length <= Math.max(0, nonZero - 1), `${label}: too many payments`);

    const balanceOf = new Map(balances.map((entry) => [entry.memberId, entry.balancePaise]));
    const payers = new Set();
    const receivers = new Set();
    let totalPaid = 0;
    let totalOwedToCreditors = 0;
    for (const entry of balances) {
      if (entry.balancePaise > 0) totalOwedToCreditors += entry.balancePaise;
    }
    for (const payment of payments) {
      assert.ok(Number.isSafeInteger(payment.amountPaise) && payment.amountPaise > 0, `${label}: amount`);
      assert.ok(balanceOf.get(payment.fromMemberId) < 0, `${label}: payer must be a debtor`);
      assert.ok(balanceOf.get(payment.toMemberId) > 0, `${label}: receiver must be a creditor`);
      payers.add(payment.fromMemberId);
      receivers.add(payment.toMemberId);
      totalPaid += payment.amountPaise;
    }
    assert.equal(totalPaid, totalOwedToCreditors, `${label}: money moved`);
    for (const payer of payers) {
      assert.ok(!receivers.has(payer), `${label}: ${payer} both pays and receives`);
    }

    assert.deepEqual(simplifyDebts(balances), payments, `${label}: deterministic`);
  }
});

test("random small groups: never fewer payments than the brute-force minimum, never more than n-1 (seeded)", () => {
  const random = makeRandom(77);
  let notMinimal = 0;
  for (let run = 0; run < 1500; run++) {
    const balances = makeRandomBalances(random, 8, 12);
    const greedy = simplifyDebts(balances).length;
    const best = minimumNumberOfPayments(balances.map((entry) => entry.balancePaise));
    assert.ok(best <= greedy, `run ${run}: greedy ${greedy} is below the minimum ${best}`);
    assert.ok(greedy <= Math.max(0, countNonZero(balances) - 1), `run ${run}`);
    if (greedy > best) notMinimal++;
  }
  // Not an assertion about the algorithm: just proof the generator does reach the interesting cases.
  assert.ok(notMinimal > 0, "expected the generator to produce at least one case where greedy is not minimal");
});

test("random groups end to end: settling the simplified payments brings every balance to zero (seeded)", () => {
  const random = makeRandom(5150);
  for (let run = 0; run < 1000; run++) {
    const memberCount = random.nextInt(2, 7);
    const members = [];
    for (let number = 1; number <= memberCount; number++) members.push(`p${number}`);

    const expenses = [];
    const expenseCount = random.nextInt(0, 12);
    for (let count = 0; count < expenseCount; count++) {
      const payerId = members[random.nextInt(0, memberCount - 1)];
      const participants = members.filter(() => random.nextInt(0, 1) === 1);
      if (participants.length === 0) participants.push(members[0]);
      const totalPaise = random.nextInt(0, 500000);
      expenses.push({ payerId, totalPaise, shares: splitEqually(totalPaise, participants) });
    }

    const balances = calculateNetBalances(members, expenses);
    const payments = simplifyDebts(balances);
    const settlements = payments.map((payment) => ({
      payerId: payment.fromMemberId,
      totalPaise: payment.amountPaise,
      shares: [{ memberId: payment.toMemberId, amountPaise: payment.amountPaise }],
    }));
    const after = calculateNetBalances(members, [...expenses, ...settlements]);
    for (const entry of after) {
      assert.equal(entry.balancePaise, 0, `run ${run} ${entry.memberId}`);
    }
  }
});
