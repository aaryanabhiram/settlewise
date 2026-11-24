// Leaving a group and removing someone from it.
//
// A member can leave only when they are settled up: their balance is exactly zero, so nobody
// is left owing them or waiting for them. The leader (the account that created the group) can
// remove any other member under the same rule. Someone who left stays in the group's member list
// (the expenses and payments that name them still need their name), marked as left; see
// memberRules.js for what that means for new records.
//
// The leader can also bring someone back (the same member, with the same id, so their old
// records are theirs again). The leader cannot leave or be removed: a group always has its leader,
// and leadership cannot be handed over. A leader who is done with a group deletes it
// (db/groupDeletion.js).
//
// The balance check and the update that marks the member are two separate steps. The update
// itself is atomic (two requests cannot both mark the same member), but an expense recorded in
// the very moment between the two steps could still give someone a balance after they left. The
// state stays valid, and the leader can bring the person back (addBackMember below).

import { getGroup, markMemberLeft, reactivateMember } from "./db/groupRepository.js";
import { getGroupBalances } from "./db/groupBalances.js";
import { checkId } from "./db/ids.js";
import { AppError, ErrorCode } from "./errors.js";
import { formatPaise } from "./money.js";
import { isLeader, memberOfUser } from "./memberRules.js";

function noSuchGroup(groupId) {
  return new AppError(ErrorCode.NOT_FOUND, `no group with id ${groupId}`);
}

// Throws unless the member's balance is exactly zero.
async function requireSettledUp(group, member) {
  const balances = await getGroupBalances(group.id);
  const { balancePaise } = balances.find((balance) => balance.memberId === member.id);
  if (balancePaise === 0) {
    return;
  }
  const position = balancePaise < 0 ? "owes" : "is owed";
  throw new AppError(
    ErrorCode.CONFLICT,
    `${member.name} is not settled up (${position} ${formatPaise(Math.abs(balancePaise))}); record the payments first`
  );
}

// The account `userId` leaves the group. Returns the updated group.
export async function leaveGroup(groupId, userId) {
  const group = await getGroup(groupId);
  const member = memberOfUser(group, userId);
  if (member === null) {
    throw noSuchGroup(groupId);
  }
  if (isLeader(group, userId)) {
    throw new AppError(
      ErrorCode.FORBIDDEN,
      "the person who created the group cannot leave it; delete the group instead"
    );
  }
  if (member.left) {
    throw new AppError(ErrorCode.CONFLICT, `${member.name} has already left the group`);
  }

  await requireSettledUp(group, member);
  return markMemberLeft(groupId, member.id);
}

// The account `actorUserId`, which must be the group's leader, removes the member `memberId`.
// Returns the updated group.
export async function removeMember(groupId, memberId, actorUserId) {
  checkId(memberId, "member id");
  const group = await getGroup(groupId);
  if (memberOfUser(group, actorUserId) === null) {
    throw noSuchGroup(groupId);
  }
  if (!isLeader(group, actorUserId)) {
    throw new AppError(ErrorCode.FORBIDDEN, "only the person who created the group can remove members");
  }

  const member = group.members.find((candidate) => candidate.id === memberId);
  if (member === undefined) {
    throw new AppError(ErrorCode.NOT_FOUND, `the group has no member with id ${memberId}`);
  }
  if (isLeader(group, member.userId)) {
    throw new AppError(ErrorCode.FORBIDDEN, "the person who created the group cannot be removed");
  }
  if (member.left) {
    throw new AppError(ErrorCode.CONFLICT, `${member.name} has already left the group`);
  }

  await requireSettledUp(group, member);
  return markMemberLeft(groupId, member.id);
}

// The account `actorUserId`, which must be the group's leader, brings back the member `memberId`,
// who had left or been removed. Returns the updated group.
export async function addBackMember(groupId, memberId, actorUserId) {
  checkId(memberId, "member id");
  const group = await getGroup(groupId);
  if (memberOfUser(group, actorUserId) === null) {
    throw noSuchGroup(groupId);
  }
  if (!isLeader(group, actorUserId)) {
    throw new AppError(ErrorCode.FORBIDDEN, "only the person who created the group can add back someone who left");
  }
  return reactivateMember(groupId, memberId);
}
