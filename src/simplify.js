// Debt simplification.
//
// Input:  net balances as calculateNetBalances returns them:
//         [{ memberId, balancePaise }], positive = is owed, negative = owes.
// Output: a short list of payments that brings every balance to zero:
//         [{ fromMemberId, toMemberId, amountPaise }]
//         meaning "fromMemberId pays amountPaise to toMemberId".
//
// Method (greedy): repeatedly take the member who is owed the most and the
// member who owes the most. The debtor pays the creditor the smaller of the
// two amounts. That settles at least one of them, so the lists shrink until
// nothing is left.

function checkBalances(balances) {
  if (!Array.isArray(balances) || balances.length === 0) {
    throw new Error("balances must be a non-empty array");
  }

  const seen = new Set();
  // BigInt so that adding up many large balances cannot lose precision.
  let sum = 0n;
  for (const entry of balances) {
    if (entry === null || typeof entry !== "object") {
      throw new Error("each balance must be an object with memberId and balancePaise");
    }
    if (typeof entry.memberId !== "string" || entry.memberId === "") {
      throw new Error("member id must be a non-empty string");
    }
    if (seen.has(entry.memberId)) {
      throw new Error(`duplicate member id: "${entry.memberId}"`);
    }
    seen.add(entry.memberId);

    if (!Number.isSafeInteger(entry.balancePaise)) {
      throw new Error(`balance of "${entry.memberId}" must be a safe integer number of paise`);
    }
    sum += BigInt(entry.balancePaise);
  }

  if (sum !== 0n) {
    throw new Error(`balances must add up to zero, but they add up to ${sum} paise`);
  }
}

// Splits the members into two lists of positive amounts, keeping input order.
// creditors: how much each is owed. debtors: how much each owes.
function splitIntoCreditorsAndDebtors(balances) {
  const creditors = [];
  const debtors = [];
  for (const entry of balances) {
    if (entry.balancePaise > 0) {
      creditors.push({ memberId: entry.memberId, remainingPaise: entry.balancePaise });
    } else if (entry.balancePaise < 0) {
      debtors.push({ memberId: entry.memberId, remainingPaise: -entry.balancePaise });
    }
  }
  return { creditors, debtors };
}

// Position of the entry with the largest remaining amount. On a tie the
// earlier entry wins (strict ">"), which keeps the result deterministic.
function indexOfLargest(entries) {
  let best = 0;
  for (let index = 1; index < entries.length; index++) {
    if (entries[index].remainingPaise > entries[best].remainingPaise) {
      best = index;
    }
  }
  return best;
}

export function simplifyDebts(balances) {
  checkBalances(balances);
  const { creditors, debtors } = splitIntoCreditorsAndDebtors(balances);

  const payments = [];
  while (creditors.length > 0 && debtors.length > 0) {
    const creditorIndex = indexOfLargest(creditors);
    const debtorIndex = indexOfLargest(debtors);
    const creditor = creditors[creditorIndex];
    const debtor = debtors[debtorIndex];

    const amountPaise = Math.min(creditor.remainingPaise, debtor.remainingPaise);
    payments.push({
      fromMemberId: debtor.memberId,
      toMemberId: creditor.memberId,
      amountPaise,
    });

    creditor.remainingPaise -= amountPaise;
    debtor.remainingPaise -= amountPaise;
    if (creditor.remainingPaise === 0) {
      creditors.splice(creditorIndex, 1);
    }
    if (debtor.remainingPaise === 0) {
      debtors.splice(debtorIndex, 1);
    }
  }

  return payments;
}
