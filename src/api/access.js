// Who may see and change what. Every group, expense and settlement belongs to a group, and
// only the group's members (registered users linked to it) may use it.
//
// A person who is not a member gets exactly the answer they would get if the thing did not
// exist ("not found", with the same message), so the answers do not reveal which groups
// exist. (The messages are the repositories' own: "no group with id ...", "no expense with
// id ...", "no settlement with id ...".)

import { AppError, ErrorCode } from "../errors.js";
import { getGroup } from "../db/groupRepository.js";
import { getExpense } from "../db/expenseRepository.js";
import { getSettlement } from "../db/settlementRepository.js";
import { isMember } from "../membership.js";

function notFound(kind, id) {
  return new AppError(ErrorCode.NOT_FOUND, `no ${kind} with id ${id}`);
}

// The group, if the user is a member of it; otherwise "not found".
export async function groupForMember(userId, groupId) {
  const group = await getGroup(groupId); // also checks the id and that the group exists
  if (!isMember(group, userId)) {
    throw notFound("group", groupId);
  }
  return group;
}

// The expense, if the user is a member of its group; otherwise "not found".
export async function expenseForMember(userId, expenseId) {
  const expense = await getExpense(expenseId);
  const group = await getGroup(expense.groupId);
  if (!isMember(group, userId)) {
    throw notFound("expense", expenseId);
  }
  return expense;
}

// The settlement, if the user is a member of its group; otherwise "not found".
export async function settlementForMember(userId, settlementId) {
  const settlement = await getSettlement(settlementId);
  const group = await getGroup(settlement.groupId);
  if (!isMember(group, userId)) {
    throw notFound("settlement", settlementId);
  }
  return settlement;
}
