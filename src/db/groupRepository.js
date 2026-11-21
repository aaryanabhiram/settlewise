// Creating and reading groups and their members.
//
// Every function takes plain values and returns plain objects:
//   { id, name, members: [{ id, name, userId }], createdBy, createdAt, updatedAt }
// where each id is a 24-character hex string. `userId` is the id of the account a member is
// (null for a person who is only a name in the group) and `createdBy` the account that created
// the group (null if it was created without one). Mongoose documents never leave
// this file, so the rest of the application does not depend on Mongoose.
// A member's `id` is what the balance and settlement code uses as `memberId`.

import { Group } from "./groupModel.js";
import { AppError, ErrorCode } from "../errors.js";
import { checkId } from "./ids.js";
import { normalizeName, nameKeyOf } from "../names.js";

export const MAX_MEMBERS_PER_GROUP = 50;
export const MAX_GROUPS_PER_LIST = 100;
const DEFAULT_GROUPS_PER_LIST = 20;

function checkGroupId(groupId) {
  checkId(groupId, "group id");
}

// Turns a stored group (from .toObject() or .lean()) into the plain shape above.
function toPlainGroup(stored) {
  return {
    id: String(stored._id),
    name: stored.name,
    members: stored.members.map((member) => ({
      id: String(member._id),
      name: member.name,
      userId: member.userId ? String(member.userId) : null,
    })),
    createdBy: stored.createdBy ? String(stored.createdBy) : null,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}

// Checks a list of member names given when a group is created and returns
// them as [{ name, nameKey, userId }]. Names that differ only in capital letters count
// as the same name.
//
// With a `creator` ({ id, displayName }) the creator is the first member (linked to their
// account) and the list may be empty or left out: it names the other people. Without one the
// list is required and must not be empty.
function prepareMembers(rawMemberNames, creator) {
  let rawNames = rawMemberNames;
  if (creator === null) {
    if (!Array.isArray(rawNames) || rawNames.length === 0) {
      throw new AppError(ErrorCode.INVALID_INPUT, "a group needs a non-empty array of member names");
    }
  } else {
    if (rawNames === undefined) {
      rawNames = [];
    }
    if (!Array.isArray(rawNames)) {
      throw new AppError(ErrorCode.INVALID_INPUT, "memberNames must be an array of names");
    }
    rawNames = [creator.displayName, ...rawNames];
  }
  if (rawNames.length > MAX_MEMBERS_PER_GROUP) {
    throw new AppError(ErrorCode.INVALID_INPUT, `a group can have at most ${MAX_MEMBERS_PER_GROUP} members`);
  }

  const seenKeys = new Set();
  const members = [];
  for (const [position, rawName] of rawNames.entries()) {
    const name = normalizeName(rawName, "member name");
    const nameKey = nameKeyOf(name);
    if (seenKeys.has(nameKey)) {
      throw new AppError(ErrorCode.INVALID_INPUT, `member name given more than once: "${name}"`);
    }
    seenKeys.add(nameKey);
    members.push({ name, nameKey, userId: creator !== null && position === 0 ? creator.id : null });
  }
  return members;
}

// `creator` is the account that creates the group, as { id, displayName }, or null.
export async function createGroup(rawGroupName, rawMemberNames, creator = null) {
  const name = normalizeName(rawGroupName, "group name");
  const members = prepareMembers(rawMemberNames, creator);

  const created = await Group.create({ name, members, createdBy: creator === null ? null : creator.id });
  return toPlainGroup(created.toObject());
}

export async function getGroup(groupId) {
  checkGroupId(groupId);

  const stored = await Group.findById(groupId).lean();
  if (stored === null) {
    throw new AppError(ErrorCode.NOT_FOUND, `no group with id ${groupId}`);
  }
  return toPlainGroup(stored);
}

// Newest groups first. `limit` is how many to return (1 to MAX_GROUPS_PER_LIST). With a
// `memberUserId` only the groups that account is a member of are listed (the application
// always passes it: nobody sees groups they do not belong to).
export async function listGroups(limit = DEFAULT_GROUPS_PER_LIST, memberUserId = null) {
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_GROUPS_PER_LIST) {
    throw new AppError(ErrorCode.INVALID_INPUT, `limit must be a whole number from 1 to ${MAX_GROUPS_PER_LIST}`);
  }

  let filter = {};
  if (memberUserId !== null) {
    checkId(memberUserId, "user id");
    filter = { "members.userId": memberUserId };
  }

  // _id is the tie-breaker for groups created in the same millisecond.
  const stored = await Group.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit).lean();
  return stored.map(toPlainGroup);
}

// Adds one member and returns the updated group.
//
// The checks "no member with this name yet" and "group not full" are part of
// the update's filter, so MongoDB tests them and adds the member in one
// atomic step. Reading the group first, checking in JavaScript and then
// writing would let two requests that arrive together both pass the check.
export async function addMember(groupId, rawMemberName) {
  checkGroupId(groupId);
  const name = normalizeName(rawMemberName, "member name");
  const nameKey = nameKeyOf(name);

  const updated = await Group.findOneAndUpdate(
    {
      _id: groupId,
      "members.nameKey": { $ne: nameKey },
      $expr: { $lt: [{ $size: "$members" }, MAX_MEMBERS_PER_GROUP] },
    },
    { $push: { members: { name, nameKey } } },
    { returnDocument: "after" }
  ).lean();

  if (updated !== null) {
    return toPlainGroup(updated);
  }

  // Nothing matched. Look again only to give a precise reason. (The state may
  // have changed in between; the answer is then a best explanation, not a lock.)
  const existing = await Group.findById(groupId).lean();
  if (existing === null) {
    throw new AppError(ErrorCode.NOT_FOUND, `no group with id ${groupId}`);
  }
  if (existing.members.some((member) => member.nameKey === nameKey)) {
    throw new AppError(ErrorCode.CONFLICT, `the group already has a member named "${name}"`);
  }
  throw new AppError(ErrorCode.CONFLICT, `the group already has ${MAX_MEMBERS_PER_GROUP} members`);
}

// Adds a registered user to a group as a member (linked to their account) and returns the
// updated group. The member's name is the user's display name.
//
// Like addMember, the checks are part of the update's filter so that MongoDB makes them and
// adds the member in one atomic step: the user is not in the group yet, the name is not taken,
// the group is not full.
export async function addUserMember(groupId, user) {
  checkGroupId(groupId);
  checkId(user.id, "user id");
  const nameKey = nameKeyOf(user.displayName);

  const updated = await Group.findOneAndUpdate(
    {
      _id: groupId,
      "members.userId": { $ne: user.id },
      "members.nameKey": { $ne: nameKey },
      $expr: { $lt: [{ $size: "$members" }, MAX_MEMBERS_PER_GROUP] },
    },
    { $push: { members: { name: user.displayName, nameKey, userId: user.id } } },
    { returnDocument: "after" }
  ).lean();

  if (updated !== null) {
    return toPlainGroup(updated);
  }

  const existing = await Group.findById(groupId).lean();
  if (existing === null) {
    throw new AppError(ErrorCode.NOT_FOUND, `no group with id ${groupId}`);
  }
  if (existing.members.some((member) => member.userId && String(member.userId) === user.id)) {
    throw new AppError(ErrorCode.CONFLICT, `${user.displayName} is already a member of the group`);
  }
  if (existing.members.some((member) => member.nameKey === nameKey)) {
    throw new AppError(
      ErrorCode.CONFLICT,
      `the group already has a member named "${user.displayName}"; add them by a different name instead`
    );
  }
  throw new AppError(ErrorCode.CONFLICT, `the group already has ${MAX_MEMBERS_PER_GROUP} members`);
}
