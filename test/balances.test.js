import { test } from "node:test";
import assert from "node:assert/strict";

import { calculateNetBalances } from "../src/balances.js";
import { parseRupeesToPaise } from "../src/money.js";
import { splitEqually, splitByExact } from "../src/splits.js";
import { makeRandom } from "./prng.js";

const MAX_SAFE = Number.MAX_SAFE_INTEGER;

// ---------- small helpers ----------

function expense(payerId, totalPaise, shares) {
  return { payerId, totalPaise, shares };
}

function share(memberId, amountPaise) {
  return { memberId, amountPaise };
}

function balancesAsObject(result) {
  const asObject = {};
  for (const entry of result) {
    asObject[entry.memberId] = entry.balancePaise;
  }
  return asObject;
}

function sumOfBalances(result) {
  let sum = 0;
  for (const entry of result) {
    sum += entry.balancePaise;
  }
  return sum;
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

function copyOf(value) {
  return JSON.parse(JSON.stringify(value));
}

// ---------- fixed cases ----------

test("one expense, three participants: the worked example from the docs", () => {
  const total = parseRupeesToPaise("90.00");
  const shares = splitEqually(total, ["alice", "bob", "charlie"]);
  const result = calculateNetBalances(["alice", "bob", "charlie"], [expense("alice", total, shares)]);

  assert.deepEqual(result, [
    { memberId: "alice", balancePaise: 6000 },
    { memberId: "bob", balancePaise: -3000 },
    { memberId: "charlie", balancePaise: -3000 },
  ]);
  assert.equal(sumOfBalances(result), 0);
});

test("uneven equal split: the remainder paise shows up in the balances", () => {
  // 100.00 between 3: alice 3334, bob 3333, charlie 3333; bob paid.
  const shares = splitEqually(10000, ["alice", "bob", "charlie"]);
  const result = calculateNetBalances(["alice", "bob", "charlie"], [expense("bob", 10000, shares)]);
  assert.deepEqual(balancesAsObject(result), { alice: -3334, bob: 6667, charlie: -3333 });
  assert.equal(sumOfBalances(result), 0);
});

test("several expenses with overlapping and different participants", () => {
  const members = ["alice", "bob", "charlie", "dina"];
  const expenses = [
    // alice pays 90, split three ways: alice +60, bob -30, charlie -30
    expense("alice", 9000, splitEqually(9000, ["alice", "bob", "charlie"])),
    // bob pays 40 for bob and dina: bob +20, dina -20
    expense("bob", 4000, splitEqually(4000, ["bob", "dina"])),
    // charlie pays 100 with exact shares (alice 10, charlie 40, dina 50):
    // charlie +100 -40 = +60, alice -10, dina -50
    expense("charlie", 10000, [share("alice", 1000), share("charlie", 4000), share("dina", 5000)]),
  ];
  const result = calculateNetBalances(members, expenses);

  // alice: +6000 -1000 = 5000; bob: -3000 +2000 = -1000
  // charlie: -3000 +6000 = 3000; dina: -2000 -5000 = -7000
  assert.deepEqual(balancesAsObject(result), { alice: 5000, bob: -1000, charlie: 3000, dina: -7000 });
  assert.equal(sumOfBalances(result), 0);
});

test("a payer who is also a participant is credited the total and debited their own share", () => {
  const result = calculateNetBalances(["a", "b"], [expense("a", 1000, [share("a", 400), share("b", 600)])]);
  assert.deepEqual(balancesAsObject(result), { a: 600, b: -600 });
});

test("a payer who is not a participant is credited the total and debited nothing", () => {
  // policy: allowed. alice pays 90 for bob and charlie only.
  const shares = splitEqually(9000, ["bob", "charlie"]);
  const result = calculateNetBalances(["alice", "bob", "charlie"], [expense("alice", 9000, shares)]);
  assert.deepEqual(balancesAsObject(result), { alice: 9000, bob: -4500, charlie: -4500 });
  assert.equal(sumOfBalances(result), 0);
});

test("a member can end exactly settled (balance +0)", () => {
  const members = ["a", "b"];
  const expenses = [
    expense("a", 1000, [share("b", 1000)]), // a +1000, b -1000
    expense("b", 1000, [share("a", 1000)]), // b +1000, a -1000
  ];
  const result = calculateNetBalances(members, expenses);
  assert.deepEqual(balancesAsObject(result), { a: 0, b: 0 });
  // deepEqual also treats -0 and 0 as different, but check explicitly.
  for (const entry of result) {
    assert.ok(Object.is(entry.balancePaise, 0), `${entry.memberId} should be +0`);
  }
});

test("a member who takes part in nothing has balance 0", () => {
  const result = calculateNetBalances(["a", "b", "idle"], [expense("a", 100, [share("b", 100)])]);
  assert.equal(balancesAsObject(result).idle, 0);
});

test("no expenses: every balance is 0", () => {
  assert.deepEqual(calculateNetBalances(["a", "b"], []), [
    { memberId: "a", balancePaise: 0 },
    { memberId: "b", balancePaise: 0 },
  ]);
});

test("zero-value expenses are accepted and change nothing (documented policy)", () => {
  const members = ["a", "b"];
  const zeroExpense = expense("a", 0, [share("a", 0), share("b", 0)]);
  const result = calculateNetBalances(members, [zeroExpense, expense("a", 500, [share("b", 500)])]);
  assert.deepEqual(balancesAsObject(result), { a: 500, b: -500 });
  for (const entry of calculateNetBalances(members, [zeroExpense])) {
    assert.ok(Object.is(entry.balancePaise, 0));
  }
});

test("result follows the order of the member list, not the order of the expenses", () => {
  const result = calculateNetBalances(["z", "m", "a"], [expense("a", 100, [share("z", 100)])]);
  assert.deepEqual(result.map((entry) => entry.memberId), ["z", "m", "a"]);
});

test("member ids that look like object property names are ordinary ids", () => {
  const members = ["__proto__", "constructor", "toString"];
  const shares = [share("constructor", 100), share("toString", 200)];
  const result = calculateNetBalances(members, [expense("__proto__", 300, shares)]);
  assert.deepEqual(result, [
    { memberId: "__proto__", balancePaise: 300 },
    { memberId: "constructor", balancePaise: -100 },
    { memberId: "toString", balancePaise: -200 },
  ]);
});

test("a single-member group paying for themselves nets to zero", () => {
  const result = calculateNetBalances(["solo"], [expense("solo", 700, [share("solo", 700)])]);
  assert.deepEqual(result, [{ memberId: "solo", balancePaise: 0 }]);
});

test("works together with the equal and exact split functions from the split module", () => {
  const exactShares = splitByExact(2500, [share("a", 1000), share("b", 1500)]);
  const result = calculateNetBalances(["a", "b"], [expense("b", 2500, exactShares)]);
  assert.deepEqual(balancesAsObject(result), { a: -1000, b: 1000 });
});

// ---------- invalid member list ----------

test("rejects a bad member list", () => {
  assert.throws(() => calculateNetBalances([], []), /non-empty array/);
  assert.throws(() => calculateNetBalances("abc", []), /non-empty array/);
  assert.throws(() => calculateNetBalances(undefined, []), /non-empty array/);
  assert.throws(() => calculateNetBalances(["a", ""], []), /non-empty string/);
  assert.throws(() => calculateNetBalances(["a", 7], []), /non-empty string/);
  assert.throws(() => calculateNetBalances(["a", "b", "a"], []), /duplicate member id in member list: "a"/);
});

test("rejects expenses that are not an array", () => {
  for (const value of [undefined, null, {}, "x"]) {
    assert.throws(() => calculateNetBalances(["a"], value), /expenses must be an array/);
  }
});

// ---------- invalid expenses ----------

test("rejects an expense that is not an object", () => {
  for (const bad of [null, undefined, 5, "x"]) {
    assert.throws(() => calculateNetBalances(["a"], [bad]), /expense 0: expense must be an object/);
  }
});

test("rejects an unknown, missing or malformed payer", () => {
  const shares = [share("a", 100)];
  assert.throws(() => calculateNetBalances(["a"], [expense("ghost", 100, shares)]), /payer "ghost" is not a member/);
  assert.throws(() => calculateNetBalances(["a"], [expense(undefined, 100, shares)]), /payer "undefined"/);
  assert.throws(() => calculateNetBalances(["a"], [expense("", 100, shares)]), /payer "" is not a member/);
  assert.throws(() => calculateNetBalances(["a"], [expense(7, 100, shares)]), /payer "7"/);
});

test("rejects an unknown participant, and does not infer a missing member", () => {
  const shares = [share("a", 50), share("ghost", 50)];
  assert.throws(() => calculateNetBalances(["a"], [expense("a", 100, shares)]), /participant "ghost" is not a member/);
});

test("rejects a malformed participant id", () => {
  assert.throws(() => calculateNetBalances(["a"], [expense("a", 100, [share("", 100)])]), /member id must be/);
  assert.throws(() => calculateNetBalances(["a"], [expense("a", 100, [share(5, 100)])]), /member id must be/);
});

test("rejects duplicate participants in one expense", () => {
  const shares = [share("a", 50), share("a", 50)];
  assert.throws(() => calculateNetBalances(["a", "b"], [expense("a", 100, shares)]), /duplicate member id: "a"/);
});

test("rejects shares that add up to too little or too much", () => {
  assert.throws(
    () => calculateNetBalances(["a", "b"], [expense("a", 100, [share("a", 40), share("b", 59)])]),
    /add up to 99 paise, but the total is 100/
  );
  assert.throws(
    () => calculateNetBalances(["a", "b"], [expense("a", 100, [share("a", 40), share("b", 61)])]),
    /more than the total/
  );
});

test("rejects negative, fractional, unsafe and non-number totals", () => {
  const shares = [share("a", 0)];
  for (const total of [-1, 1.5, NaN, Infinity, MAX_SAFE + 1, "100", null, undefined]) {
    assert.throws(
      () => calculateNetBalances(["a"], [expense("a", total, shares)]),
      /expense 0: total must/,
      `total ${String(total)}`
    );
  }
});

test("rejects negative, fractional, unsafe and non-number share amounts", () => {
  for (const amount of [-1, 0.5, NaN, Infinity, MAX_SAFE + 1, "50", null, undefined]) {
    assert.throws(
      () => calculateNetBalances(["a", "b"], [expense("a", 100, [share("a", amount), share("b", 100)])]),
      /expense 0: amount for "a" must/,
      `amount ${String(amount)}`
    );
  }
});

test("rejects missing or empty share lists", () => {
  for (const shares of [undefined, null, [], "x"]) {
    assert.throws(() => calculateNetBalances(["a"], [expense("a", 0, shares)]), /share list must be a non-empty array/);
  }
});

test("rejects shares that are not objects", () => {
  assert.throws(() => calculateNetBalances(["a"], [expense("a", 10, [null])]), /each share must be an object/);
});

test("the error names the position of the bad expense", () => {
  const good = expense("a", 100, [share("b", 100)]);
  const bad = expense("ghost", 100, [share("b", 100)]);
  assert.throws(() => calculateNetBalances(["a", "b"], [good, good, bad]), /^Error: expense 2: payer "ghost"/);
});

test("one bad expense means no result at all, never a partial one", () => {
  const good = expense("a", 100, [share("b", 100)]);
  const bad = expense("a", 100, [share("b", 99)]);
  assert.throws(() => calculateNetBalances(["a", "b"], [good, bad]));
});

// ---------- safe-integer overflow ----------

test("accepts balances that reach exactly the largest safe integer", () => {
  const result = calculateNetBalances(["a", "b"], [expense("a", MAX_SAFE, [share("b", MAX_SAFE)])]);
  assert.deepEqual(balancesAsObject(result), { a: MAX_SAFE, b: -MAX_SAFE });
});

test("rejects a credit that would take a balance past the safe range", () => {
  const first = expense("a", MAX_SAFE, [share("b", MAX_SAFE)]);
  const second = expense("a", 1, [share("b", 1)]);
  assert.throws(
    () => calculateNetBalances(["a", "b"], [first, second]),
    /expense 1: balance of "a" would leave the safe integer range/
  );
});

test("rejects a debit that would take a balance below the safe range", () => {
  // b is debited MAX_SAFE by the first expense, then debited 1 more by the second.
  const first = expense("a", MAX_SAFE, [share("b", MAX_SAFE)]);
  const second = expense("c", 1, [share("b", 1)]);
  assert.throws(
    () => calculateNetBalances(["a", "b", "c"], [first, second]),
    /balance of "b" would leave the safe integer range/
  );
});

test("many large expenses add up exactly or are rejected, never rounded", () => {
  const big = 2 ** 52; // exactly representable
  const one = expense("a", big, [share("b", big)]);
  // a: 2^52 after one, 2^53 after two -> not a safe integer
  assert.doesNotThrow(() => calculateNetBalances(["a", "b"], [one]));
  assert.throws(() => calculateNetBalances(["a", "b"], [one, one]), /safe integer range/);
});

test("the overflow check is conservative: it looks at each step, not only the final balance", () => {
  // a is credited MAX_SAFE and then debited its own share in the same expense,
  // after already holding 1 from before: the credit step overflows even
  // though the final balance (1) would have been fine.
  const warmUp = expense("a", 1, [share("b", 1)]);
  const big = expense("a", MAX_SAFE, [share("a", MAX_SAFE)]);
  assert.throws(() => calculateNetBalances(["a", "b"], [warmUp, big]), /safe integer range/);
});

// ---------- determinism and mutation ----------

test("the same input always gives the same output", () => {
  const members = ["a", "b", "c"];
  const expenses = [
    expense("a", 3001, splitEqually(3001, ["a", "b", "c"])),
    expense("c", 500, [share("a", 100), share("b", 400)]),
  ];
  const first = calculateNetBalances(members, expenses);
  const second = calculateNetBalances(members, expenses);
  assert.deepEqual(first, second);
});

test("does not change its inputs (frozen inputs would throw on any write)", () => {
  const members = ["a", "b", "c"];
  const expenses = [
    expense("a", 3001, splitEqually(3001, ["a", "b", "c"])),
    expense("c", 500, [share("a", 100), share("b", 400)]),
  ];
  const membersBefore = copyOf(members);
  const expensesBefore = copyOf(expenses);
  deepFreeze(members);
  deepFreeze(expenses);

  calculateNetBalances(members, expenses);

  assert.deepEqual(members, membersBefore);
  assert.deepEqual(expenses, expensesBefore);
});

test("the result does not share objects with the input", () => {
  const members = ["a"];
  const result = calculateNetBalances(members, []);
  result[0].balancePaise = 999;
  result.push({ memberId: "x", balancePaise: 1 });
  assert.deepEqual(members, ["a"]);
  assert.deepEqual(calculateNetBalances(members, []), [{ memberId: "a", balancePaise: 0 }]);
});

// ---------- seeded random cases ----------

function makeRandomGroup(random) {
  const memberCount = random.nextInt(1, 8);
  const members = [];
  for (let number = 1; number <= memberCount; number++) {
    members.push(`m${number}`);
  }

  const expenses = [];
  const expenseCount = random.nextInt(0, 25);
  for (let run = 0; run < expenseCount; run++) {
    const payerId = members[random.nextInt(0, memberCount - 1)];

    // a random non-empty group of participants (payer may or may not be in it)
    let participants = members.filter(() => random.nextInt(0, 1) === 1);
    if (participants.length === 0) {
      participants = [members[random.nextInt(0, memberCount - 1)]];
    }

    let totalPaise;
    let shares;
    if (random.nextInt(0, 1) === 0) {
      totalPaise = random.nextInt(0, 5000000);
      shares = splitEqually(totalPaise, participants);
    } else {
      // exact shares: pick the amounts first, then the total is their sum
      shares = participants.map((memberId) => share(memberId, random.nextInt(0, 1000)));
      totalPaise = 0;
      for (const entry of shares) {
        totalPaise += entry.amountPaise;
      }
    }
    expenses.push(expense(payerId, totalPaise, shares));
  }
  return { members, expenses };
}

// A second, deliberately different way to compute the same answer:
// add up everything each member paid, add up everything each member owes, subtract.
function referenceBalances(members, expenses) {
  const paid = {};
  const owed = {};
  for (const member of members) {
    paid[member] = 0;
    owed[member] = 0;
  }
  for (const item of expenses) {
    paid[item.payerId] += item.totalPaise;
    for (const entry of item.shares) {
      owed[entry.memberId] += entry.amountPaise;
    }
  }
  return members.map((member) => ({ memberId: member, balancePaise: paid[member] - owed[member] }));
}

test("random groups: balances sum to zero and match an independent calculation (seeded)", () => {
  const random = makeRandom(9001);
  for (let run = 0; run < 3000; run++) {
    const { members, expenses } = makeRandomGroup(random);
    const result = calculateNetBalances(members, expenses);

    assert.equal(sumOfBalances(result), 0, `run ${run}`);
    assert.deepEqual(result, referenceBalances(members, expenses), `run ${run}`);
  }
});

test("random groups: the order of the expenses does not change the balances (seeded)", () => {
  const random = makeRandom(31337);
  for (let run = 0; run < 1000; run++) {
    const { members, expenses } = makeRandomGroup(random);
    const reversed = [...expenses].reverse();
    assert.deepEqual(calculateNetBalances(members, reversed), calculateNetBalances(members, expenses), `run ${run}`);
  }
});

test("random groups: dropping one expense and adding it back changes balances by exactly its effect (seeded)", () => {
  const random = makeRandom(555);
  for (let run = 0; run < 500; run++) {
    const { members, expenses } = makeRandomGroup(random);
    if (expenses.length === 0) continue;
    const last = expenses[expenses.length - 1];
    const without = calculateNetBalances(members, expenses.slice(0, -1));
    const alone = calculateNetBalances(members, [last]);
    const withAll = calculateNetBalances(members, expenses);
    for (let position = 0; position < members.length; position++) {
      assert.equal(
        withAll[position].balancePaise,
        without[position].balancePaise + alone[position].balancePaise,
        `run ${run} member ${members[position]}`
      );
    }
  }
});
