// Test helper (not a test file): the smallest possible number of payments for a
// set of balances, found by brute force. Only for small groups.
//
// Idea: a set of people whose balances add up to zero can settle among
// themselves with (size - 1) payments, and no fewer if the set cannot be split
// into smaller zero-sum sets. So the minimum for everybody is
//   (people with a non-zero balance) - (most zero-sum groups they can be split into).
//
// bestGroups[mask] = most zero-sum groups the people in `mask` can be split
// into, or -1 if the people in `mask` do not add up to zero as a whole.

export function minimumNumberOfPayments(balanceAmounts) {
  const amounts = balanceAmounts.filter((amount) => amount !== 0);
  const count = amounts.length;
  if (count === 0) {
    return 0;
  }
  if (count > 14) {
    throw new Error("too many people for brute force");
  }

  const everyone = (1 << count) - 1;
  const sumOfMask = new Array(everyone + 1).fill(0);
  for (let mask = 1; mask <= everyone; mask++) {
    const lowestBit = mask & -mask;
    const position = Math.log2(lowestBit);
    sumOfMask[mask] = sumOfMask[mask ^ lowestBit] + amounts[position];
  }

  const bestGroups = new Array(everyone + 1).fill(-1);
  bestGroups[0] = 0;
  for (let mask = 1; mask <= everyone; mask++) {
    if (sumOfMask[mask] !== 0) {
      continue;
    }
    // Try every smaller zero-sum piece of this mask as one group.
    let best = 1; // the whole mask as a single group
    for (let piece = (mask - 1) & mask; piece > 0; piece = (piece - 1) & mask) {
      if (sumOfMask[piece] === 0 && bestGroups[mask ^ piece] >= 1) {
        best = Math.max(best, 1 + bestGroups[mask ^ piece]);
      }
    }
    bestGroups[mask] = best;
  }

  return count - bestGroups[everyone];
}
