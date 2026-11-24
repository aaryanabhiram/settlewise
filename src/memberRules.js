// Rules about who is in a group, who has left it and who leads it. Pure functions on the plain
// group objects the repository returns (see db/groupRepository.js); nothing here touches the
// database.
//
//   member    a person in the group: { id, name, userId, left, leftAt, hidden }
//   left      the member left, or was removed. They stay in the list so that the expenses and
//             payments that name them still make sense, but no new record may involve them.
//   leader    the account that created the group (`group.createdBy`).

import { AppError, ErrorCode } from "./errors.js";

// The member that this account is, or null. Only a string can be an account id: a member who is
// just a name has `userId: null`, and "no user" must never match one.
export function memberOfUser(group, userId) {
  if (typeof userId !== "string") {
    return null;
  }
  return group.members.find((member) => member.userId === userId) ?? null;
}

export function isLeader(group, userId) {
  return typeof userId === "string" && group.createdBy === userId;
}

// Refuses a record (an expense or a payment) that involves someone who has left the group.
// `memberIds` are the ids of everybody the record names: payer, participants, payer and receiver.
export function assertNobodyHasLeft(group, memberIds) {
  const involved = new Set(memberIds);
  const gone = group.members.filter((member) => member.left && involved.has(member.id));
  if (gone.length === 0) {
    return;
  }
  const names = gone.map((member) => `"${member.name}"`).join(", ");
  throw new AppError(
    ErrorCode.CONFLICT,
    `${names} left the group, so records that involve them cannot be added or changed; add them back first`
  );
}
