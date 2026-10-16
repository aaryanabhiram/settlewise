// Net balances for a group.
//
// Sign convention (used everywhere):
//   positive balance -> the member is owed money
//   negative balance -> the member owes money
//   zero             -> the member is settled
//
// An expense is { payerId, totalPaise, shares } where shares is the list
// { memberId, amountPaise } that the split functions produce.
// The payer is credited the full total; every share debits its member.

import { splitByExact } from "./splits.js";

// Returns a Set of the member ids so lookups are quick. The caller's list is
// not changed.
function checkMemberList(memberIds) {
  if (!Array.isArray(memberIds) || memberIds.length === 0) {
    throw new Error("member list must be a non-empty array");
  }

  const known = new Set();
  for (const memberId of memberIds) {
    if (typeof memberId !== "string" || memberId === "") {
      throw new Error("member id must be a non-empty string");
    }
    if (known.has(memberId)) {
      throw new Error(`duplicate member id in member list: "${memberId}"`);
    }
    known.add(memberId);
  }
  return known;
}

// Checks one expense and returns its validated parts.
// splitByExact (from the split module) checks the total, the amounts, the
// duplicate ids and that the amounts add up to the total.
function checkExpense(expense, knownMembers) {
  if (expense === null || typeof expense !== "object") {
    throw new Error("expense must be an object with payerId, totalPaise and shares");
  }

  if (!knownMembers.has(expense.payerId)) {
    throw new Error(`payer "${String(expense.payerId)}" is not a member of the group`);
  }

  const shares = splitByExact(expense.totalPaise, expense.shares);
  for (const share of shares) {
    if (!knownMembers.has(share.memberId)) {
      throw new Error(`participant "${share.memberId}" is not a member of the group`);
    }
  }

  return { payerId: expense.payerId, totalPaise: expense.totalPaise, shares };
}

// Adds a signed change to one member's balance. Every balance must stay a
// safe integer: a sum that leaves that range is rounded by JavaScript and
// can never be a safe integer, so this check cannot be fooled by rounding.
function addToBalance(balances, memberId, changePaise) {
  const newBalance = balances.get(memberId) + changePaise;
  if (!Number.isSafeInteger(newBalance)) {
    throw new Error(`balance of "${memberId}" would leave the safe integer range`);
  }
  balances.set(memberId, newBalance);
}

function applyExpense(balances, expense) {
  addToBalance(balances, expense.payerId, expense.totalPaise);
  for (const share of expense.shares) {
    addToBalance(balances, share.memberId, -share.amountPaise);
  }
}

// memberIds: every member of the group, in the order the result should use.
// expenses:  the expenses to add up (may be empty).
// Returns a new array [{ memberId, balancePaise }], one entry per member, in
// the order of memberIds. Throws, and returns nothing, if anything is invalid.
export function calculateNetBalances(memberIds, expenses) {
  const knownMembers = checkMemberList(memberIds);
  if (!Array.isArray(expenses)) {
    throw new Error("expenses must be an array");
  }

  const balances = new Map();
  for (const memberId of memberIds) {
    balances.set(memberId, 0);
  }

  for (let index = 0; index < expenses.length; index++) {
    try {
      const expense = checkExpense(expenses[index], knownMembers);
      applyExpense(balances, expense);
    } catch (error) {
      throw new Error(`expense ${index}: ${error.message}`);
    }
  }

  return memberIds.map((memberId) => ({
    memberId,
    balancePaise: balances.get(memberId),
  }));
}
