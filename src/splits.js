// Splitting a total (in paise) between members.
// A share is a plain object: { memberId: "asha", amountPaise: 3334 }.
// Both functions return a new array and never change their arguments.

import { assertPaise } from "./money.js";

function assertMemberId(memberId) {
  if (typeof memberId !== "string" || memberId === "") {
    throw new Error("member id must be a non-empty string");
  }
}

function assertUniqueMemberIds(memberIds) {
  const seen = new Set();
  for (const memberId of memberIds) {
    assertMemberId(memberId);
    if (seen.has(memberId)) {
      throw new Error(`duplicate member id: "${memberId}"`);
    }
    seen.add(memberId);
  }
}

// Equal split. total = count * baseShare + extraPaise, with 0 <= extraPaise < count.
// The first `extraPaise` members in the given order pay one paise more.
// Example: 10000 paise between 3 members -> 3334, 3333, 3333.
export function splitEqually(totalPaise, memberIds) {
  assertPaise(totalPaise, "total");
  if (!Array.isArray(memberIds) || memberIds.length === 0) {
    throw new Error("member list must be a non-empty array");
  }
  assertUniqueMemberIds(memberIds);

  const count = memberIds.length;
  const baseShare = Math.floor(totalPaise / count);
  const extraPaise = totalPaise % count;

  const shares = [];
  for (let index = 0; index < count; index++) {
    const getsExtraPaise = index < extraPaise;
    shares.push({
      memberId: memberIds[index],
      amountPaise: getsExtraPaise ? baseShare + 1 : baseShare,
    });
  }
  return shares;
}

// Exact split. The caller says what each member owes; we only check that the
// amounts are valid and add up to the total. Nothing is adjusted or rounded.
export function splitByExact(totalPaise, shares) {
  assertPaise(totalPaise, "total");
  if (!Array.isArray(shares) || shares.length === 0) {
    throw new Error("share list must be a non-empty array");
  }

  const memberIds = [];
  for (const share of shares) {
    if (share === null || typeof share !== "object") {
      throw new Error("each share must be an object with memberId and amountPaise");
    }
    memberIds.push(share.memberId);
  }
  assertUniqueMemberIds(memberIds);

  // The running sum is compared with the total after every addition, so the
  // loop stops at the first amount that takes it past the total. That one
  // addition can produce a value beyond the safe-integer range, where it may be
  // rounded, but the rounded value is still greater than the total, so the
  // comparison below still rejects it. A sum that is not past the total is
  // never rounded, because it is no larger than the total.
  let runningSum = 0;
  const result = [];
  for (const share of shares) {
    assertPaise(share.amountPaise, `amount for "${share.memberId}"`);
    runningSum += share.amountPaise;
    if (runningSum > totalPaise) {
      throw new Error(`shares add up to more than the total of ${totalPaise} paise`);
    }
    result.push({ memberId: share.memberId, amountPaise: share.amountPaise });
  }

  if (runningSum !== totalPaise) {
    throw new Error(`shares add up to ${runningSum} paise, but the total is ${totalPaise}`);
  }
  return result;
}
