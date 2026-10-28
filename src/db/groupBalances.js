// Balances and suggested payments for a group, worked out from what is stored.
//
// Nothing here is stored. Each call reads the group's members, its expenses
// and its settlements that have not been voided, and runs the pure functions
// (calculateNetBalances, simplifyDebts) on them. A settlement is treated as
// an expense in which the paying member pays the receiving member.
//
// The expenses and the settlements are read with two separate queries, so a
// change made by someone else between the two can be seen in one and not the
// other. The result is still a valid set of balances (they add up to zero)
// because every stored record balances on its own; it may just not be the
// state at a single instant.

import { Expense } from "./expenseModel.js";
import { Settlement } from "./settlementModel.js";
import { getGroup } from "./groupRepository.js";
import { calculateNetBalances } from "../balances.js";
import { simplifyDebts } from "../simplify.js";

function expenseForBalances(stored) {
  return {
    payerId: stored.payerId,
    totalPaise: stored.totalPaise,
    shares: stored.shares.map((share) => ({ memberId: share.memberId, amountPaise: share.amountPaise })),
  };
}

function settlementAsExpense(stored) {
  return {
    payerId: stored.fromMemberId,
    totalPaise: stored.amountPaise,
    shares: [{ memberId: stored.toMemberId, amountPaise: stored.amountPaise }],
  };
}

// [{ memberId, balancePaise }] in the order of the group's members.
// Positive: the member is owed money. Negative: the member owes money.
export async function getGroupBalances(groupId) {
  const group = await getGroup(groupId); // checks the id and that the group exists
  const memberIds = group.members.map((member) => member.id);

  const expenses = await Expense.find({ groupId, voidedAt: null }).sort({ createdAt: 1, _id: 1 }).lean();
  const settlements = await Settlement.find({ groupId, voidedAt: null }).sort({ createdAt: 1, _id: 1 }).lean();

  const items = [...expenses.map(expenseForBalances), ...settlements.map(settlementAsExpense)];
  return calculateNetBalances(memberIds, items);
}

// The payments that would settle the group, as simplifyDebts suggests them.
export async function getSuggestedPayments(groupId) {
  const balances = await getGroupBalances(groupId);
  return simplifyDebts(balances);
}
