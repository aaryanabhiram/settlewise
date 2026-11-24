// Recording and voiding settlements (a payment from one member to another).
//
// Every function returns plain objects:
//   { id, groupId, fromMemberId, toMemberId, amountPaise, voided, voidedAt, createdAt, updatedAt }
//
// A settlement is never edited. A wrong one is voided; if a corrected payment
// is needed it is recorded as a new settlement.

import { Settlement } from "./settlementModel.js";
import { getGroup } from "./groupRepository.js";
import { checkId } from "./ids.js";
import { AppError, ErrorCode } from "../errors.js";
import { assertPaise } from "../money.js";
import { assertNobodyHasLeft } from "../memberRules.js";

export const MAX_SETTLEMENTS_PER_LIST = 200;
const DEFAULT_SETTLEMENTS_PER_LIST = 50;

function invalidInput(message) {
  return new AppError(ErrorCode.INVALID_INPUT, message);
}

function toPlainSettlement(stored) {
  return {
    id: String(stored._id),
    groupId: String(stored.groupId),
    fromMemberId: stored.fromMemberId,
    toMemberId: stored.toMemberId,
    amountPaise: stored.amountPaise,
    voided: stored.voidedAt !== null,
    voidedAt: stored.voidedAt,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}

// Checks a payment against the members of its group and returns the cleaned content.
function preparePayment(group, input) {
  if (input === null || typeof input !== "object") {
    throw invalidInput("settlement must be an object with fromMemberId, toMemberId and amountPaise");
  }

  const memberIds = new Set(group.members.map((member) => member.id));
  if (!memberIds.has(input.fromMemberId)) {
    throw invalidInput(`paying member "${String(input.fromMemberId)}" is not a member of the group`);
  }
  if (!memberIds.has(input.toMemberId)) {
    throw invalidInput(`receiving member "${String(input.toMemberId)}" is not a member of the group`);
  }
  if (input.fromMemberId === input.toMemberId) {
    throw invalidInput("a member cannot settle with themselves");
  }

  try {
    assertPaise(input.amountPaise, "amount");
  } catch (error) {
    throw invalidInput(error.message);
  }
  if (input.amountPaise === 0) {
    throw invalidInput("amount must be greater than zero");
  }

  assertNobodyHasLeft(group, [input.fromMemberId, input.toMemberId]);

  return { fromMemberId: input.fromMemberId, toMemberId: input.toMemberId, amountPaise: input.amountPaise };
}

export async function recordSettlement(groupId, input) {
  const group = await getGroup(groupId); // also checks the id
  const payment = preparePayment(group, input);

  const created = await Settlement.create({ groupId, ...payment, voidedAt: null });
  return toPlainSettlement(created.toObject());
}

// One settlement by id (the HTTP layer uses it to find out which group a settlement belongs to
// before it lets anyone change it).
export async function getSettlement(settlementId) {
  checkId(settlementId, "settlement id");
  const stored = await Settlement.findById(settlementId).lean();
  if (stored === null) {
    throw new AppError(ErrorCode.NOT_FOUND, `no settlement with id ${settlementId}`);
  }
  return toPlainSettlement(stored);
}

// A group's settlements, newest first. Voided ones are left out unless `includeVoided` is true.
export async function listSettlements(groupId, { limit = DEFAULT_SETTLEMENTS_PER_LIST, includeVoided = false } = {}) {
  await getGroup(groupId); // checks the id and that the group exists
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_SETTLEMENTS_PER_LIST) {
    throw invalidInput(`limit must be a whole number from 1 to ${MAX_SETTLEMENTS_PER_LIST}`);
  }

  const filter = includeVoided ? { groupId } : { groupId, voidedAt: null };
  const stored = await Settlement.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit).lean();
  return stored.map(toPlainSettlement);
}

// Voids a settlement. The filter "not voided yet" makes this safe when two
// requests arrive together: exactly one of them voids it, the other gets a conflict.
// A payment that involves someone who left the group cannot be voided (that would change the
// balance they left with).
export async function voidSettlement(settlementId) {
  const settlement = await getSettlement(settlementId); // also checks the id
  if (!settlement.voided) {
    assertNobodyHasLeft(await getGroup(settlement.groupId), [settlement.fromMemberId, settlement.toMemberId]);
  }

  const updated = await Settlement.findOneAndUpdate(
    { _id: settlementId, voidedAt: null },
    { $set: { voidedAt: new Date() } },
    { returnDocument: "after" }
  ).lean();

  if (updated !== null) {
    return toPlainSettlement(updated);
  }

  const existing = await Settlement.findById(settlementId).lean();
  if (existing === null) {
    throw new AppError(ErrorCode.NOT_FOUND, `no settlement with id ${settlementId}`);
  }
  throw new AppError(ErrorCode.CONFLICT, "the settlement has already been voided");
}
