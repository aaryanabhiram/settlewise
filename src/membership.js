// Who is in a group, and adding people to one.
//
// A member is either a registered user (linked to an account, so the group shows up in their
// list) or only a name (a friend who does not use the application). Both can be in expenses
// and payments; only the first kind can open the group.

import { findUserByEmail } from "./db/userRepository.js";
import { addMember, addUserMember } from "./db/groupRepository.js";
import { AppError, ErrorCode } from "./errors.js";

// True if the account with this id is one of the group's members. A member who is only a name
// has no account (userId null), so "no user" must never match one: anything that is not an id
// is simply not a member.
export function isMember(group, userId) {
  return typeof userId === "string" && group.members.some((member) => member.userId === userId);
}

// Adds a person to the group and returns the updated group. `person` is either { name } (someone
// without an account) or { email } (someone who has registered; their display name is used).
export async function addPersonToGroup(groupId, person) {
  const hasName = person.name !== undefined;
  const hasEmail = person.email !== undefined;
  if (hasName === hasEmail) {
    throw new AppError(ErrorCode.INVALID_INPUT, "send either a name or an email address, not both and not neither");
  }

  if (hasName) {
    return addMember(groupId, person.name);
  }

  const user = await findUserByEmail(person.email);
  if (user === null) {
    throw new AppError(
      ErrorCode.NOT_FOUND,
      "nobody has registered with that email address; add the person by name instead"
    );
  }
  return addUserMember(groupId, user);
}
