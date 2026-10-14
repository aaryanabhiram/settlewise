import { test } from "node:test";
import assert from "node:assert/strict";

import { splitEqually, splitByExact } from "../src/splits.js";
import { makeRandom } from "./prng.js";

function sumOf(shares) {
  let sum = 0;
  for (const share of shares) {
    sum += share.amountPaise;
  }
  return sum;
}

function amountsOf(shares) {
  return shares.map((share) => share.amountPaise);
}

function memberIdsOf(shares) {
  return shares.map((share) => share.memberId);
}

function makeMemberIds(count) {
  const ids = [];
  for (let number = 1; number <= count; number++) {
    ids.push(`m${number}`);
  }
  return ids;
}

// ---------- splitEqually: fixed cases ----------

test("splitEqually: 10000 paise between 3 members gives 3334, 3333, 3333", () => {
  const shares = splitEqually(10000, ["asha", "bela", "chirag"]);
  assert.deepEqual(shares, [
    { memberId: "asha", amountPaise: 3334 },
    { memberId: "bela", amountPaise: 3333 },
    { memberId: "chirag", amountPaise: 3333 },
  ]);
});

test("splitEqually: exact division has no extra paise", () => {
  assert.deepEqual(amountsOf(splitEqually(900, ["a", "b", "c"])), [300, 300, 300]);
});

test("splitEqually: remainder goes to the first members in the given order", () => {
  assert.deepEqual(amountsOf(splitEqually(10, ["a", "b", "c", "d"])), [3, 3, 2, 2]);
  assert.deepEqual(amountsOf(splitEqually(11, ["a", "b", "c", "d"])), [3, 3, 3, 2]);
  assert.deepEqual(amountsOf(splitEqually(7, ["a", "b", "c", "d"])), [2, 2, 2, 1]);
});

test("splitEqually: total smaller than the member count gives some members 0", () => {
  assert.deepEqual(amountsOf(splitEqually(2, ["a", "b", "c", "d"])), [1, 1, 0, 0]);
});

test("splitEqually: total of zero gives everyone 0", () => {
  assert.deepEqual(amountsOf(splitEqually(0, ["a", "b"])), [0, 0]);
});

test("splitEqually: one member pays everything", () => {
  assert.deepEqual(splitEqually(1234, ["solo"]), [{ memberId: "solo", amountPaise: 1234 }]);
});

test("splitEqually: keeps the member order it was given", () => {
  const shares = splitEqually(100, ["z", "a", "m"]);
  assert.deepEqual(memberIdsOf(shares), ["z", "a", "m"]);
});

test("splitEqually: works at the largest safe total", () => {
  const total = Number.MAX_SAFE_INTEGER;
  for (const count of [1, 2, 3, 7, 1000]) {
    const shares = splitEqually(total, makeMemberIds(count));
    assert.equal(sumOf(shares), total, `${count} members`);
  }
});

test("splitEqually: does not change the member list it was given", () => {
  const memberIds = ["a", "b", "c"];
  splitEqually(100, memberIds);
  assert.deepEqual(memberIds, ["a", "b", "c"]);
});

// ---------- splitEqually: validation ----------

test("splitEqually rejects an empty member list", () => {
  assert.throws(() => splitEqually(100, []), /non-empty array/);
});

test("splitEqually rejects a member list that is not an array", () => {
  for (const value of [undefined, null, "abc", { length: 2 }]) {
    assert.throws(() => splitEqually(100, value), /non-empty array/);
  }
});

test("splitEqually rejects duplicate member ids", () => {
  assert.throws(() => splitEqually(100, ["a", "b", "a"]), /duplicate member id: "a"/);
});

test("splitEqually rejects bad member ids", () => {
  for (const badId of ["", 7, null, undefined, {}]) {
    assert.throws(() => splitEqually(100, ["a", badId]), /member id must be a non-empty string/);
  }
});

test("splitEqually rejects bad totals", () => {
  for (const total of [-1, 1.5, NaN, Infinity, "100", null, undefined, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => splitEqually(total, ["a", "b"]), /total must/);
  }
});

// ---------- splitEqually: the invariant, checked over many generated cases ----------

test("splitEqually: sum equals total and shares differ by at most 1 (deterministic random cases)", () => {
  const random = makeRandom(424242);
  for (let run = 0; run < 5000; run++) {
    const count = random.nextInt(1, 60);
    const magnitude = random.nextInt(0, 3);
    const total =
      magnitude === 0 ? random.nextInt(0, 100)
      : magnitude === 1 ? random.nextInt(0, 1000000)
      : magnitude === 2 ? random.nextInt(0, 1000000000000)
      : Number.MAX_SAFE_INTEGER - random.nextInt(0, 1000);

    const shares = splitEqually(total, makeMemberIds(count));
    const amounts = amountsOf(shares);
    const label = `total=${total} count=${count}`;

    assert.equal(shares.length, count, label);
    assert.equal(sumOf(shares), total, label);
    assert.ok(Math.max(...amounts) - Math.min(...amounts) <= 1, label);
    // larger shares come first: the list never goes up
    for (let index = 1; index < amounts.length; index++) {
      assert.ok(amounts[index] <= amounts[index - 1], label);
    }
  }
});

// ---------- splitByExact: fixed cases ----------

test("splitByExact returns the amounts it was given when they add up", () => {
  const shares = splitByExact(1000, [
    { memberId: "asha", amountPaise: 700 },
    { memberId: "bela", amountPaise: 300 },
  ]);
  assert.deepEqual(shares, [
    { memberId: "asha", amountPaise: 700 },
    { memberId: "bela", amountPaise: 300 },
  ]);
});

test("splitByExact allows a member with 0 as long as the sum is right", () => {
  const shares = splitByExact(500, [
    { memberId: "a", amountPaise: 0 },
    { memberId: "b", amountPaise: 500 },
  ]);
  assert.equal(sumOf(shares), 500);
});

test("splitByExact accepts a total of 0 when every amount is 0", () => {
  assert.equal(sumOf(splitByExact(0, [{ memberId: "a", amountPaise: 0 }])), 0);
});

test("splitByExact returns copies, not the caller's objects", () => {
  const input = [{ memberId: "a", amountPaise: 10 }];
  const output = splitByExact(10, input);
  assert.notEqual(output[0], input[0]);
  output[0].amountPaise = 99;
  assert.equal(input[0].amountPaise, 10);
});

test("splitByExact drops extra properties on the shares", () => {
  const output = splitByExact(10, [{ memberId: "a", amountPaise: 10, note: "x" }]);
  assert.deepEqual(output, [{ memberId: "a", amountPaise: 10 }]);
});

test("splitByExact works with the largest safe total", () => {
  const total = Number.MAX_SAFE_INTEGER;
  const shares = splitByExact(total, [
    { memberId: "a", amountPaise: total - 1 },
    { memberId: "b", amountPaise: 1 },
  ]);
  assert.equal(sumOf(shares), total);
});

// ---------- splitByExact: validation ----------

test("splitByExact rejects amounts that add up to less than the total", () => {
  assert.throws(
    () => splitByExact(1000, [{ memberId: "a", amountPaise: 600 }, { memberId: "b", amountPaise: 399 }]),
    /add up to 999 paise, but the total is 1000/
  );
});

test("splitByExact rejects amounts that add up to more than the total", () => {
  assert.throws(
    () => splitByExact(1000, [{ memberId: "a", amountPaise: 600 }, { memberId: "b", amountPaise: 401 }]),
    /more than the total/
  );
});

test("splitByExact rejects negative, fractional and non-number amounts", () => {
  for (const amount of [-1, 0.5, NaN, Infinity, "100", null, undefined]) {
    assert.throws(
      () => splitByExact(100, [{ memberId: "a", amountPaise: amount }, { memberId: "b", amountPaise: 100 }]),
      /amount for "a" must/,
      `rejecting ${String(amount)}`
    );
  }
});

test("splitByExact rejects a negative amount even when the amounts sum to the total", () => {
  // -50 + 150 = 100 matches the total, so only the per-amount check catches it.
  assert.throws(
    () => splitByExact(100, [{ memberId: "a", amountPaise: -50 }, { memberId: "b", amountPaise: 150 }]),
    /must not be negative/
  );
});

test("splitByExact rejects an overshoot followed by a negative amount", () => {
  // The running sum passes the total on the first amount, before -50 is reached.
  assert.throws(
    () => splitByExact(100, [{ memberId: "a", amountPaise: 150 }, { memberId: "b", amountPaise: -50 }]),
    /more than the total/
  );
});

test("splitByExact still rejects an overshoot whose sum is beyond the safe-integer range", () => {
  const total = Number.MAX_SAFE_INTEGER;
  // true sums: 2^54 - 2 (not exactly representable), then 2^53 (just past the total)
  const bigOvershoot = [{ memberId: "a", amountPaise: total }, { memberId: "b", amountPaise: total }];
  const smallOvershoot = [{ memberId: "a", amountPaise: total - 1 }, { memberId: "b", amountPaise: 2 }];
  assert.throws(() => splitByExact(total, bigOvershoot), /more than the total/);
  assert.throws(() => splitByExact(total, smallOvershoot), /more than the total/);
});

test("splitByExact rejects duplicate member ids", () => {
  assert.throws(
    () => splitByExact(100, [{ memberId: "a", amountPaise: 50 }, { memberId: "a", amountPaise: 50 }]),
    /duplicate member id: "a"/
  );
});

test("splitByExact rejects empty or non-array share lists", () => {
  for (const value of [[], undefined, null, "x"]) {
    assert.throws(() => splitByExact(0, value), /non-empty array/);
  }
});

test("splitByExact rejects shares that are not objects", () => {
  for (const badShare of [null, 5, "a", undefined]) {
    assert.throws(() => splitByExact(10, [badShare]), /each share must be an object/);
  }
});

test("splitByExact rejects bad member ids and bad totals", () => {
  assert.throws(() => splitByExact(10, [{ memberId: "", amountPaise: 10 }]), /member id must be/);
  assert.throws(() => splitByExact(10, [{ amountPaise: 10 }]), /member id must be/);
  assert.throws(() => splitByExact(-1, [{ memberId: "a", amountPaise: 0 }]), /total must/);
  assert.throws(() => splitByExact(1.5, [{ memberId: "a", amountPaise: 1 }]), /total must/);
});

// ---------- splitByExact: random cases ----------

test("splitByExact: accepts random valid splits and rejects them when one paise is added (deterministic)", () => {
  const random = makeRandom(777);
  for (let run = 0; run < 3000; run++) {
    const count = random.nextInt(1, 30);
    const input = [];
    let total = 0;
    for (let index = 0; index < count; index++) {
      const amountPaise = random.nextInt(0, 5000000);
      input.push({ memberId: `m${index}`, amountPaise });
      total += amountPaise;
    }

    assert.deepEqual(splitByExact(total, input), input);
    assert.throws(() => splitByExact(total + 1, input), /add up to/);
    if (total > 0) {
      assert.throws(() => splitByExact(total - 1, input), /more than the total/);
    }
  }
});
