// Creating and reading groups and their members.
//
// Every function takes plain values and returns plain objects:
//   { id, name, members: [{ id, name }], createdAt, updatedAt }
// where each id is a 24-character hex string. Mongoose documents never leave
// this file, so the rest of the application does not depend on Mongoose.
// A member's `id` is what the balance and settlement code uses as `memberId`.

import { Group } from "./groupModel.js";
import { AppError, ErrorCode } from "../errors.js";
import { normalizeName, nameKeyOf } from "../names.js";

export const MAX_MEMBERS_PER_GROUP = 50;
export const MAX_GROUPS_PER_LIST = 100;
const DEFAULT_GROUPS_PER_LIST = 20;

const OBJECT_ID_TEXT = /^[0-9a-f]{24}$/i;

function checkGroupId(groupId) {
  if (typeof groupId !== "string" || !OBJECT_ID_TEXT.test(groupId)) {
    throw new AppError(ErrorCode.INVALID_INPUT, "group id must be a 24-character hex string");
  }
}

// Turns a stored group (from .toObject() or .lean()) into the plain shape above.
function toPlainGroup(stored) {
  return {
    id: String(stored._id),
    name: stored.name,
    members: stored.members.map((member) => ({ id: String(member._id), name: member.name })),
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}

// Checks a list of member names given when a group is created and returns
// them as [{ name, nameKey }]. Names that differ only in capital letters count
// as the same name.
function prepareMembers(rawMemberNames) {
  if (!Array.isArray(rawMemberNames) || rawMemberNames.length === 0) {
    throw new AppError(ErrorCode.INVALID_INPUT, "a group needs a non-empty array of member names");
  }
  if (rawMemberNames.length > MAX_MEMBERS_PER_GROUP) {
    throw new AppError(ErrorCode.INVALID_INPUT, `a group can have at most ${MAX_MEMBERS_PER_GROUP} members`);
  }

  const seenKeys = new Set();
  const members = [];
  for (const rawName of rawMemberNames) {
    const name = normalizeName(rawName, "member name");
    const nameKey = nameKeyOf(name);
    if (seenKeys.has(nameKey)) {
      throw new AppError(ErrorCode.INVALID_INPUT, `member name given more than once: "${name}"`);
    }
    seenKeys.add(nameKey);
    members.push({ name, nameKey });
  }
  return members;
}

export async function createGroup(rawGroupName, rawMemberNames) {
  const name = normalizeName(rawGroupName, "group name");
  const members = prepareMembers(rawMemberNames);

  const created = await Group.create({ name, members });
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

// Newest groups first. `limit` is how many to return (1 to MAX_GROUPS_PER_LIST).
export async function listGroups(limit = DEFAULT_GROUPS_PER_LIST) {
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_GROUPS_PER_LIST) {
    throw new AppError(ErrorCode.INVALID_INPUT, `limit must be a whole number from 1 to ${MAX_GROUPS_PER_LIST}`);
  }

  // _id is the tie-breaker for groups created in the same millisecond.
  const stored = await Group.find().sort({ createdAt: -1, _id: -1 }).limit(limit).lean();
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
