// Who is in a group, and adding people to one.
//
// A member is either a registered user (linked to an account, so the group shows up in their
// list) or only a name (a friend who does not use the application). Both can be in expenses
// and payments; only the first kind can open the group.
//
// Someone who left the group (or was removed) is still in its member list, marked as left. They
// are brought back by the group's leader (lifecycle.js), not added again as a new person.

import { findUserByEmail } from "./db/userRepository.js";
import { addMember, addUserMember } from "./db/groupRepository.js";
import { AppError, ErrorCode } from "./errors.js";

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
