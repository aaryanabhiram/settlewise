// Small questions about the members of a group, answered from the group the API sent.
// A member who has left the group (`left`) stays in the list: the expenses and payments that
// name them still need their name.

// The members who are still in the group (the ones that can be chosen in a new expense or payment).
export function membersStillIn(group) {
  return group.members.filter((member) => !member.left);
}

// Only a user with an id can be a member: members who are only names have `userId: null`, and
// "no id" must never match one of them.
function hasId(user) {
  return user !== null && typeof user.id === "string";
}

// The member that the logged-in user is in this group, or null.
export function memberForUser(group, user) {
  if (!hasId(user)) {
    return null;
  }
  return group.members.find((member) => member.userId === user.id) ?? null;
}

// True if the user created the group (its leader).
export function isLeaderOf(group, user) {
  return hasId(user) && group.createdBy === user.id;
}

// The names of those among `memberIds` who have left the group.
export function namesOfMembersWhoLeft(group, memberIds) {
  return group.members.filter((member) => member.left && memberIds.includes(member.id)).map((member) => member.name);
}

// The balances to show: members who left are left out once they are settled (a balance of zero).
export function balancesToShow(group, balances) {
  const gone = new Set(group.members.filter((member) => member.left).map((member) => member.id));
  return balances.filter((entry) => !gone.has(entry.memberId) || entry.balancePaise !== 0);
}
