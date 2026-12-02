// Creating, reading, changing and voiding the expenses of a group.
//
// Every function takes plain values and returns plain objects:
//   { id, groupId, description, payerId, totalPaise, shares: [{ memberId, amountPaise }],
//     category, version, voided, voidedAt, createdAt, updatedAt }
// getExpense and the functions that change an expense also include
//   history: [{ version, description, payerId, totalPaise, shares, category, replacedAt }]
// which lists every earlier version, oldest first.
//
// Changing an expense uses "optimistic concurrency": the caller says which
// version it was looking at (`expectedVersion`). The change is written only if
// that is still the current version, and the old content is pushed into
// `history` in the same atomic update. If someone else changed the expense in
// the meantime, the caller gets a `conflict` and nothing is written, instead
// of silently overwriting the other change.

import { Expense } from "./expenseModel.js";
import { getGroup } from "./groupRepository.js";
import { checkId } from "./ids.js";
import { AppError, ErrorCode } from "../errors.js";
import { normalizeDescription } from "../names.js";
import { splitByExact } from "../splits.js";
import { DEFAULT_CATEGORY, normalizeCategory } from "../categories.js";
import { assertNobodyHasLeft } from "../memberRules.js";

export const MAX_EDITS_PER_EXPENSE = 100;
export const MAX_EXPENSES_PER_LIST = 200;
const DEFAULT_EXPENSES_PER_LIST = 50;

function invalidInput(message) {
  return new AppError(ErrorCode.INVALID_INPUT, message);
}

function checkExpectedVersion(expectedVersion) {
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw invalidInput("expected version must be a whole number of 1 or more");
  }
}

function toPlainShares(shares) {
  return shares.map((share) => ({ memberId: share.memberId, amountPaise: share.amountPaise }));
}

// Turns a stored expense (from .toObject() or .lean()) into the plain shape above.
function toPlainExpense(stored, includeHistory) {
  const plain = {
    id: String(stored._id),
    groupId: String(stored.groupId),
    description: stored.description,
    payerId: stored.payerId,
    totalPaise: stored.totalPaise,
    shares: toPlainShares(stored.shares),
    category: stored.category ?? DEFAULT_CATEGORY,
    version: stored.version,
    voided: stored.voidedAt !== null,
    voidedAt: stored.voidedAt,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
  if (includeHistory) {
    plain.history = stored.history.map((previous) => ({
      version: previous.version,
      description: previous.description,
      payerId: previous.payerId,
      totalPaise: previous.totalPaise,
      shares: toPlainShares(previous.shares),
      category: previous.category ?? DEFAULT_CATEGORY,
      replacedAt: previous.replacedAt,
    }));
  }
  return plain;
}

// Checks the content of an expense against the members of its group and
// returns the cleaned content to store. The money rules (non-negative whole
// paise, shares that add up exactly, no duplicate participants) come from
// splitByExact; this function adds the rules that need the group: everybody named is a
// member, and nobody named has left the group. A category is optional (no category means
// "Other") and must be one of the fixed list.
function prepareExpense(group, input) {
  if (input === null || typeof input !== "object") {
    throw invalidInput("expense must be an object with description, payerId, totalPaise and shares");
  }

  const description = normalizeDescription(input.description, "description");

  const memberIds = new Set(group.members.map((member) => member.id));
  if (!memberIds.has(input.payerId)) {
    throw invalidInput(`payer "${String(input.payerId)}" is not a member of the group`);
  }

  let shares;
  try {
    shares = splitByExact(input.totalPaise, input.shares);
  } catch (error) {
    throw invalidInput(error.message);
  }
  for (const share of shares) {
    if (!memberIds.has(share.memberId)) {
      throw invalidInput(`participant "${share.memberId}" is not a member of the group`);
    }
  }

  if (input.totalPaise === 0) {
    throw invalidInput("total must be greater than zero");
  }

  assertNobodyHasLeft(group, [input.payerId, ...shares.map((share) => share.memberId)]);

  let category = DEFAULT_CATEGORY;
  if (input.category !== undefined) {
    category = normalizeCategory(input.category);
    if (category === null) {
      throw invalidInput("category must be one of the listed categories");
    }
  }

  return { description, payerId: input.payerId, totalPaise: input.totalPaise, shares, category };
}

// What, if anything, stops this change from being made to the stored expense?
// Returns an AppError, or null when the expense can be changed. `stored` is the
// expense as last read (null if there is none).
function problemWithChange(stored, expenseId, expectedVersion, isEdit) {
  if (stored === null) {
    return new AppError(ErrorCode.NOT_FOUND, `no expense with id ${expenseId}`);
  }
  if (stored.voidedAt !== null) {
    return new AppError(ErrorCode.CONFLICT, "the expense has been voided and can no longer be changed");
  }
  if (stored.version !== expectedVersion) {
    return new AppError(
      ErrorCode.CONFLICT,
      `the expense is at version ${stored.version}, but version ${expectedVersion} was expected; reload it and try again`
    );
  }
  if (isEdit && stored.history.length >= MAX_EDITS_PER_EXPENSE) {
    return new AppError(ErrorCode.CONFLICT, `the expense has already been edited ${MAX_EDITS_PER_EXPENSE} times`);
  }
  return null;
}

// Everybody a stored expense names: its payer and its participants.
function peopleIn(stored) {
  return [stored.payerId, ...stored.shares.map((share) => share.memberId)];
}

// The content an expense has now, as an entry for `history`.
function snapshotOf(stored) {
  return {
    version: stored.version,
    description: stored.description,
    payerId: stored.payerId,
    totalPaise: stored.totalPaise,
    shares: toPlainShares(stored.shares),
    category: stored.category ?? DEFAULT_CATEGORY,
    replacedAt: new Date(),
  };
}

export async function createExpense(groupId, input) {
  const group = await getGroup(groupId); // also checks the id
  const content = prepareExpense(group, input);

  const created = await Expense.create({ groupId, ...content, version: 1, voidedAt: null, history: [] });
  return toPlainExpense(created.toObject(), true);
}

export async function getExpense(expenseId) {
  checkId(expenseId, "expense id");

  const stored = await Expense.findById(expenseId).lean();
  if (stored === null) {
    throw new AppError(ErrorCode.NOT_FOUND, `no expense with id ${expenseId}`);
  }
  return toPlainExpense(stored, true);
}

// A group's expenses, newest first, without their history. Voided expenses are
// left out unless `includeVoided` is true.
export async function listExpenses(groupId, { limit = DEFAULT_EXPENSES_PER_LIST, includeVoided = false } = {}) {
  await getGroup(groupId); // checks the id and that the group exists
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_EXPENSES_PER_LIST) {
    throw invalidInput(`limit must be a whole number from 1 to ${MAX_EXPENSES_PER_LIST}`);
  }

  const filter = includeVoided ? { groupId } : { groupId, voidedAt: null };
  const stored = await Expense.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit).lean();
  return stored.map((expense) => toPlainExpense(expense, false));
}

// Replaces the content of an expense and returns it with its new version.
// `input` has the same fields as for createExpense; nothing is merged with the old content.
export async function updateExpense(expenseId, expectedVersion, input) {
  checkId(expenseId, "expense id");
  checkExpectedVersion(expectedVersion);

  const before = await Expense.findById(expenseId).lean();
  const problem = problemWithChange(before, expenseId, expectedVersion, true);
  if (problem !== null) {
    throw problem;
  }

  const group = await getGroup(String(before.groupId));
  assertNobodyHasLeft(group, peopleIn(before)); // the old content too: it is replaced, not kept
  const content = prepareExpense(group, input);

  // The filter asks MongoDB to apply the change only if the version is still
  // the one we read, and MongoDB decides that at the moment of the write.
  // Every change to an expense raises `version` by one and adds one entry to
  // `history`, so a matching version also means the expense is still not
  // voided and its history is still as long as when we read it. It also means
  // the snapshot we push is exactly the content being replaced.
  const updated = await Expense.findOneAndUpdate(
    { _id: expenseId, version: expectedVersion },
    {
      $set: content,
      $inc: { version: 1 },
      $push: { history: snapshotOf(before) },
    },
    { returnDocument: "after" }
  ).lean();

  if (updated === null) {
    throw await explainFailedChange(expenseId, expectedVersion, true);
  }
  return toPlainExpense(updated, true);
}

// Marks an expense as voided. It stays stored and readable but no longer counts
// towards balances. Voiding is a versioned change like any other.
export async function voidExpense(expenseId, expectedVersion) {
  checkId(expenseId, "expense id");
  checkExpectedVersion(expectedVersion);

  const before = await Expense.findById(expenseId).lean();
  const problem = problemWithChange(before, expenseId, expectedVersion, false);
  if (problem !== null) {
    throw problem;
  }
  // Voiding takes the expense out of the balances, which would change the balance of anyone
  // in it; for someone who left, that would undo the "settled up" they left with.
  assertNobodyHasLeft(await getGroup(String(before.groupId)), peopleIn(before));

  // Same reasoning as in updateExpense: a matching version is all that is needed.
  const updated = await Expense.findOneAndUpdate(
    { _id: expenseId, version: expectedVersion },
    {
      $set: { voidedAt: new Date() },
      $inc: { version: 1 },
      $push: { history: snapshotOf(before) },
    },
    { returnDocument: "after" }
  ).lean();

  if (updated === null) {
    throw await explainFailedChange(expenseId, expectedVersion, false);
  }
  return toPlainExpense(updated, true);
}

// The write matched nothing. Read the expense again to say why. (It may have
// changed again in between; the answer then explains, it does not lock.)
async function explainFailedChange(expenseId, expectedVersion, isEdit) {
  const stored = await Expense.findById(expenseId).lean();
  const problem = problemWithChange(stored, expenseId, expectedVersion, isEdit);
  if (problem !== null) {
    return problem;
  }
  return new AppError(ErrorCode.CONFLICT, "the expense could not be changed just now; reload it and try again");
}
