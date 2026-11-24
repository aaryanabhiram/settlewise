// Who may see and change what. Every group, expense and settlement belongs to a group, and
// only the group's members (registered users linked to it) may use it.
//
// A person who is not a member gets exactly the answer they would get if the thing did not
// exist ("not found", with the same message), so the answers do not reveal which groups
// exist. (The messages are the repositories' own: "no group with id ...", "no expense with
// id ...", "no settlement with id ...".) A member who has taken a group off their list counts
// as no longer a member.
//
// Two levels of access:
//   * reading: every member, including one who has left the group (the history stays readable);
//   * changing: only members who are still in the group. Someone who left is told so (403), not
//     "not found": they know the group exists.

import { AppError, ErrorCode } from "../errors.js";
import { getGroup } from "../db/groupRepository.js";
import { getExpense } from "../db/expenseRepository.js";
import { getSettlement } from "../db/settlementRepository.js";
import { memberOfUser } from "../memberRules.js";

function notFound(kind, id) {
  return new AppError(ErrorCode.NOT_FOUND, `no ${kind} with id ${id}`);
}

// Throws "not found" unless the user is a member who can still see the group.
function requireVisibleMember(group, userId, kind, id) {
  const member = memberOfUser(group, userId);
  if (member === null || member.hidden) {
    throw notFound(kind, id);
  }
  return member;
}

function requireStillInGroup(member) {
  if (member.left) {
    throw new AppError(ErrorCode.FORBIDDEN, "you have left this group, so you can read it but not change it");
  }
}

// The group, if the user is a member of it (even one who has left); otherwise "not found".
export async function groupForMember(userId, groupId) {
  const group = await getGroup(groupId); // also checks the id and that the group exists
  requireVisibleMember(group, userId, "group", groupId);
  return group;
}

// The group, if the user is a member who is still in it; "not found" for a stranger, forbidden
// for someone who left.
export async function groupForActiveMember(userId, groupId) {
  const group = await getGroup(groupId);
  requireStillInGroup(requireVisibleMember(group, userId, "group", groupId));
  return group;
}

// The expense, if the user is a member of its group; otherwise "not found".
export async function expenseForMember(userId, expenseId) {
  const expense = await getExpense(expenseId);
  const group = await getGroup(expense.groupId);
  requireVisibleMember(group, userId, "expense", expenseId);
  return expense;
}

// The expense, if the user is a member who is still in its group.
export async function expenseForActiveMember(userId, expenseId) {
  const expense = await getExpense(expenseId);
  const group = await getGroup(expense.groupId);
  requireStillInGroup(requireVisibleMember(group, userId, "expense", expenseId));
  return expense;
}

// The settlement, if the user is a member who is still in its group.
export async function settlementForActiveMember(userId, settlementId) {
  const settlement = await getSettlement(settlementId);
  const group = await getGroup(settlement.groupId);
  requireStillInGroup(requireVisibleMember(group, userId, "settlement", settlementId));
  return settlement;
}
