// Leaving, removing, coming back, taking a group off one's list and deleting a group: the group
// repository functions, the rules in lifecycle.js and membership.js, and the rule that records
// cannot involve someone who left. Against a real MongoDB server started for this file.
//
// The cast: Asha created the group (its leader), Bela is a registered member, Dev is only a name.

import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import { startTestDatabase, stopTestDatabase, emptyAllCollections } from "./dbHarness.js";
import {
  addUserMember,
  createGroup,
  getGroup,
  hideGroupForUser,
  listGroups,
  markMemberLeft,
  reactivateMember,
} from "../src/db/groupRepository.js";
import { deleteGroupAndRecords } from "../src/db/groupDeletion.js";
import { getGroupBalances } from "../src/db/groupBalances.js";
import { createExpense, getExpense, updateExpense, voidExpense, listExpenses } from "../src/db/expenseRepository.js";
import { recordSettlement, voidSettlement, listSettlements } from "../src/db/settlementRepository.js";
import { Group } from "../src/db/groupModel.js";
import { Expense } from "../src/db/expenseModel.js";
import { Settlement } from "../src/db/settlementModel.js";
import { createUser } from "../src/db/userRepository.js";
import { addBackMember, leaveGroup, removeMember } from "../src/lifecycle.js";
import { addPersonToGroup } from "../src/membership.js";
import { AppError, ErrorCode } from "../src/errors.js";

const MISSING_ID = "0123456789abcdef01234567";

let database;

before(async () => {
  database = await startTestDatabase();
}, { timeout: 600000 });

afterEach(async () => {
  await emptyAllCollections();
});

after(async () => {
  await stopTestDatabase(database);
});

async function user(name) {
  return createUser({ email: `${name.toLowerCase()}@example.com`, displayName: name, passwordHash: "x" });
}

async function assertAppError(promise, code, pattern) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof AppError, String(error));
    assert.equal(error.code, code);
    assert.match(error.message, pattern);
    return true;
  });
}

// A group with Asha (leader), Dev (a name) and Bela (an account), in this order.
async function trip() {
  const asha = await user("Asha");
  const bela = await user("Bela");
  const created = await createGroup("Goa", ["Dev"], asha);
  const group = await addUserMember(created.id, bela);
  const [ashaId, devId, belaId] = group.members.map((member) => member.id);
  return { asha, bela, group, groupId: group.id, ashaId, devId, belaId };
}

// A dinner of `total` paise paid by `payerId` and shared exactly as `shares` ([[memberId, paise], ...]).
function dinner(groupId, payerId, total, shares) {
  return createExpense(groupId, {
    description: "Dinner",
    payerId,
    totalPaise: total,
    shares: shares.map(([memberId, amountPaise]) => ({ memberId, amountPaise })),
  });
}

function memberById(group, memberId) {
  return group.members.find((member) => member.id === memberId);
}

// ---------- the member's new fields ----------

test("a new member has not left and has not hidden the group", async () => {
  const { group } = await trip();
  for (const member of group.members) {
    assert.deepEqual([member.left, member.leftAt, member.hidden], [false, null, false]);
  }
});

test("members stored before leaving existed (no leftAt, no hidden) read as in the group and not hidden", async () => {
  const asha = await user("Asha");
  const bela = await user("Bela");
  const memberId = () => new mongoose.Types.ObjectId();
  const { insertedId } = await Group.collection.insertOne({
    name: "Old",
    members: [
      { _id: memberId(), name: "Asha", nameKey: "asha", userId: new mongoose.Types.ObjectId(asha.id) },
      { _id: memberId(), name: "Bela", nameKey: "bela", userId: new mongoose.Types.ObjectId(bela.id) },
    ],
    createdBy: new mongoose.Types.ObjectId(asha.id),
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const groupId = String(insertedId);

  const group = await getGroup(groupId);
  assert.deepEqual(group.members.map((member) => [member.left, member.hidden]), [[false, false], [false, false]]);
  assert.equal((await listGroups(20, bela.id)).length, 1, "the group is listed");

  const afterLeaving = await leaveGroup(groupId, bela.id);
  assert.equal(memberById(afterLeaving, group.members[1].id).left, true);
  await hideGroupForUser(groupId, bela.id);
  assert.equal((await listGroups(20, bela.id)).length, 0);
});

// ---------- markMemberLeft ----------

test("markMemberLeft marks exactly that member as having left and keeps everybody in the list", async () => {
  const { groupId, ashaId, devId, belaId } = await trip();
  const before = Date.now();
  const updated = await markMemberLeft(groupId, devId);

  assert.equal(updated.members.length, 3);
  assert.deepEqual(updated.members.map((member) => member.left), [false, true, false]);
  assert.ok(updated.members[1].leftAt instanceof Date);
  assert.ok(updated.members[1].leftAt.getTime() >= before - 1000);
  assert.equal(updated.members[1].leftAt.getTime() <= Date.now(), true);
  assert.deepEqual(updated.members.map((member) => member.id), [ashaId, devId, belaId], "same members, same order, same ids");
  assert.deepEqual(await getGroup(groupId), updated, "what is stored is what was returned");
});

test("markMemberLeft refuses a member who has already left, and keeps the first time", async () => {
  const { groupId, devId } = await trip();
  const first = await markMemberLeft(groupId, devId);
  await assertAppError(markMemberLeft(groupId, devId), ErrorCode.CONFLICT, /Dev has already left the group/);
  assert.deepEqual((await getGroup(groupId)).members[1].leftAt, first.members[1].leftAt);
});

test("markMemberLeft reports an unknown member, an unknown group and malformed ids", async () => {
  const { groupId, devId } = await trip();
  await assertAppError(markMemberLeft(groupId, MISSING_ID), ErrorCode.NOT_FOUND, /no member with id/);
  await assertAppError(markMemberLeft(MISSING_ID, devId), ErrorCode.NOT_FOUND, /no group with id/);
  await assertAppError(markMemberLeft("nope", devId), ErrorCode.INVALID_INPUT, /group id/);
  await assertAppError(markMemberLeft(groupId, "nope"), ErrorCode.INVALID_INPUT, /member id/);
});

test("of several requests to mark the same member at once, exactly one succeeds", async () => {
  for (let round = 0; round < 10; round += 1) {
    const { groupId, devId } = await trip();
    const results = await Promise.allSettled([markMemberLeft(groupId, devId), markMemberLeft(groupId, devId), markMemberLeft(groupId, devId)]);
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1, `round ${round}`);
    for (const result of results.filter((result) => result.status === "rejected")) {
      assert.equal(result.reason.code, ErrorCode.CONFLICT);
    }
    await emptyAllCollections(); // the next round creates the same test accounts again
  }
});

// ---------- reactivateMember ----------

test("reactivateMember brings a member back with the same id, and the group shows up on their list again", async () => {
  const { groupId, bela, belaId } = await trip();
  await markMemberLeft(groupId, belaId);
  await hideGroupForUser(groupId, bela.id);
  assert.equal((await listGroups(20, bela.id)).length, 0);

  const back = await reactivateMember(groupId, belaId);
  const member = memberById(back, belaId);
  assert.deepEqual([member.left, member.leftAt, member.hidden], [false, null, false]);
  assert.equal(member.userId, bela.id);
  assert.equal((await listGroups(20, bela.id)).length, 1);
});

test("reactivateMember refuses a member who is in the group, and reports unknown ones", async () => {
  const { groupId, devId } = await trip();
  await assertAppError(reactivateMember(groupId, devId), ErrorCode.CONFLICT, /Dev is already in the group/);
  await assertAppError(reactivateMember(groupId, MISSING_ID), ErrorCode.NOT_FOUND, /no member with id/);
  await assertAppError(reactivateMember(MISSING_ID, devId), ErrorCode.NOT_FOUND, /no group with id/);
});

test("of several requests to bring a member back at once, exactly one succeeds", async () => {
  const { groupId, devId } = await trip();
  await markMemberLeft(groupId, devId);
  const results = await Promise.allSettled([reactivateMember(groupId, devId), reactivateMember(groupId, devId)]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
});

// ---------- hideGroupForUser and the list of groups ----------

test("a member who left still sees the group in their list until they take it off", async () => {
  const { groupId, bela, belaId } = await trip();
  await markMemberLeft(groupId, belaId);
  assert.deepEqual((await listGroups(20, bela.id)).map((group) => group.id), [groupId]);
});

test("hideGroupForUser takes the group off that account's list only, and the group stays for everybody else", async () => {
  const { groupId, asha, bela, belaId } = await trip();
  await markMemberLeft(groupId, belaId);

  const updated = await hideGroupForUser(groupId, bela.id);
  assert.equal(memberById(updated, belaId).hidden, true);
  assert.equal((await listGroups(20, bela.id)).length, 0);
  assert.equal((await listGroups(20, asha.id)).length, 1);
  assert.equal((await getGroup(groupId)).members.length, 3, "the group, and the member who left, are still stored");
});

test("hideGroupForUser needs the member to have left first", async () => {
  const { groupId, bela } = await trip();
  await assertAppError(hideGroupForUser(groupId, bela.id), ErrorCode.CONFLICT, /leave the group before/);
  assert.equal((await listGroups(20, bela.id)).length, 1, "still listed");
});

test("hideGroupForUser a second time, for a stranger, and for a missing group", async () => {
  const { groupId, bela, belaId } = await trip();
  const stranger = await user("Carol");
  await markMemberLeft(groupId, belaId);
  await hideGroupForUser(groupId, bela.id);
  await assertAppError(hideGroupForUser(groupId, bela.id), ErrorCode.CONFLICT, /already off your list/);
  await assertAppError(hideGroupForUser(groupId, stranger.id), ErrorCode.NOT_FOUND, /no group with id/);
  await assertAppError(hideGroupForUser(MISSING_ID, bela.id), ErrorCode.NOT_FOUND, /no group with id/);
  await assertAppError(hideGroupForUser(groupId, "nope"), ErrorCode.INVALID_INPUT, /user id/);
});

// ---------- leaveGroup ----------

test("a member with a zero balance can leave", async () => {
  const { groupId, bela, belaId } = await trip();
  const updated = await leaveGroup(groupId, bela.id);
  assert.equal(memberById(updated, belaId).left, true);
});

test("a member who owes money cannot leave, and the message says how much", async () => {
  const { groupId, bela, ashaId, belaId } = await trip();
  await dinner(groupId, ashaId, 9000, [[ashaId, 4500], [belaId, 4500]]);
  await assertAppError(leaveGroup(groupId, bela.id), ErrorCode.CONFLICT, /Bela is not settled up \(owes ₹45\.00\)/);
  assert.equal(memberById(await getGroup(groupId), belaId).left, false);
});

test("a member who is owed money cannot leave either", async () => {
  const { groupId, bela, ashaId, belaId } = await trip();
  await dinner(groupId, belaId, 9000, [[ashaId, 4500], [belaId, 4500]]);
  await assertAppError(leaveGroup(groupId, bela.id), ErrorCode.CONFLICT, /Bela is not settled up \(is owed ₹45\.00\)/);
});

test("after the payment that settles the balance, the member can leave", async () => {
  const { groupId, bela, ashaId, belaId } = await trip();
  await dinner(groupId, ashaId, 9000, [[ashaId, 4500], [belaId, 4500]]);
  await recordSettlement(groupId, { fromMemberId: belaId, toMemberId: ashaId, amountPaise: 4500 });
  const updated = await leaveGroup(groupId, bela.id);
  assert.equal(memberById(updated, belaId).left, true);
});

test("one paise short of settled is still not settled", async () => {
  const { groupId, bela, ashaId, belaId } = await trip();
  await dinner(groupId, ashaId, 9000, [[ashaId, 4500], [belaId, 4500]]);
  await recordSettlement(groupId, { fromMemberId: belaId, toMemberId: ashaId, amountPaise: 4499 });
  await assertAppError(leaveGroup(groupId, bela.id), ErrorCode.CONFLICT, /owes ₹0\.01/);
});

test("a voided expense does not count: its member can leave", async () => {
  const { groupId, bela, ashaId, belaId } = await trip();
  const expense = await dinner(groupId, ashaId, 9000, [[ashaId, 4500], [belaId, 4500]]);
  await voidExpense(expense.id, 1);
  const updated = await leaveGroup(groupId, bela.id);
  assert.equal(memberById(updated, belaId).left, true);
});

test("the leader cannot leave their own group", async () => {
  const { groupId, asha } = await trip();
  await assertAppError(leaveGroup(groupId, asha.id), ErrorCode.FORBIDDEN, /cannot leave it; delete the group instead/);
});

test("leaving twice is a conflict; a stranger and an unknown group are 'not found'", async () => {
  const { groupId, bela } = await trip();
  const stranger = await user("Carol");
  await leaveGroup(groupId, bela.id);
  await assertAppError(leaveGroup(groupId, bela.id), ErrorCode.CONFLICT, /Bela has already left the group/);
  await assertAppError(leaveGroup(groupId, stranger.id), ErrorCode.NOT_FOUND, /no group with id/);
  await assertAppError(leaveGroup(MISSING_ID, bela.id), ErrorCode.NOT_FOUND, /no group with id/);
  await assertAppError(leaveGroup(groupId, undefined), ErrorCode.NOT_FOUND, /no group with id/);
});

// ---------- removeMember ----------

test("the leader removes a member with a zero balance, a person with an account or only a name", async () => {
  const { groupId, asha, devId, belaId } = await trip();
  const afterDev = await removeMember(groupId, devId, asha.id);
  assert.equal(memberById(afterDev, devId).left, true);
  const afterBela = await removeMember(groupId, belaId, asha.id);
  assert.deepEqual(afterBela.members.map((member) => member.left), [false, true, true]);
});

test("the leader cannot remove a member who is not settled up", async () => {
  const { groupId, asha, ashaId, devId } = await trip();
  await dinner(groupId, ashaId, 6000, [[ashaId, 3000], [devId, 3000]]);
  await assertAppError(removeMember(groupId, devId, asha.id), ErrorCode.CONFLICT, /Dev is not settled up \(owes ₹30\.00\)/);
});

test("only the leader can remove members; the leader cannot be removed", async () => {
  const { groupId, asha, bela, ashaId, devId } = await trip();
  await assertAppError(removeMember(groupId, devId, bela.id), ErrorCode.FORBIDDEN, /only the person who created the group/);
  await assertAppError(removeMember(groupId, ashaId, asha.id), ErrorCode.FORBIDDEN, /cannot be removed/);
  assert.equal((await getGroup(groupId)).members.some((member) => member.left), false);
});

test("removeMember: a stranger, an unknown member, a member removed already, malformed ids", async () => {
  const { groupId, asha, devId } = await trip();
  const stranger = await user("Carol");
  await assertAppError(removeMember(groupId, devId, stranger.id), ErrorCode.NOT_FOUND, /no group with id/);
  await assertAppError(removeMember(groupId, MISSING_ID, asha.id), ErrorCode.NOT_FOUND, /no member with id/);
  await removeMember(groupId, devId, asha.id);
  await assertAppError(removeMember(groupId, devId, asha.id), ErrorCode.CONFLICT, /Dev has already left the group/);
  await assertAppError(removeMember(groupId, "nope", asha.id), ErrorCode.INVALID_INPUT, /member id/);
  await assertAppError(removeMember("nope", devId, asha.id), ErrorCode.INVALID_INPUT, /group id/);
});

test("a member leaving and the leader removing them at the same moment: exactly one of the two succeeds", async () => {
  const { groupId, asha, bela, belaId } = await trip();
  const results = await Promise.allSettled([leaveGroup(groupId, bela.id), removeMember(groupId, belaId, asha.id)]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  const failure = results.find((result) => result.status === "rejected");
  assert.equal(failure.reason.code, ErrorCode.CONFLICT);
});

test("balances still list the member who left, at zero", async () => {
  const { groupId, bela, belaId } = await trip();
  await leaveGroup(groupId, bela.id);
  const balances = await getGroupBalances(groupId);
  assert.equal(balances.length, 3);
  assert.deepEqual(balances.find((balance) => balance.memberId === belaId), { memberId: belaId, balancePaise: 0 });
});

// ---------- coming back (addBackMember) ----------

test("the leader brings back a member who left, and they keep their id", async () => {
  const { groupId, asha, devId } = await trip();
  await removeMember(groupId, devId, asha.id);
  const back = await addBackMember(groupId, devId, asha.id);
  assert.equal(back.members.length, 3, "no second Dev");
  assert.deepEqual([memberById(back, devId).left, memberById(back, devId).leftAt], [false, null]);
});

test("a person with an account who comes back sees the group on their list again", async () => {
  const { groupId, asha, bela, belaId } = await trip();
  await leaveGroup(groupId, bela.id);
  await hideGroupForUser(groupId, bela.id);
  assert.equal((await listGroups(20, bela.id)).length, 0);
  await addBackMember(groupId, belaId, asha.id);
  assert.equal((await listGroups(20, bela.id)).length, 1);
});

test("only the leader can bring someone back; strangers, unknown members and members who never left are refused", async () => {
  const { groupId, asha, bela, ashaId, devId } = await trip();
  const stranger = await user("Carol");
  await removeMember(groupId, devId, asha.id);

  await assertAppError(addBackMember(groupId, devId, bela.id), ErrorCode.FORBIDDEN, /only the person who created the group can add back/);
  await assertAppError(addBackMember(groupId, devId, stranger.id), ErrorCode.NOT_FOUND, /no group with id/);
  await assertAppError(addBackMember(groupId, MISSING_ID, asha.id), ErrorCode.NOT_FOUND, /no member with id/);
  await assertAppError(addBackMember(groupId, ashaId, asha.id), ErrorCode.CONFLICT, /Asha is already in the group/);
  await assertAppError(addBackMember(groupId, "nope", asha.id), ErrorCode.INVALID_INPUT, /member id/);
  assert.equal(memberById(await getGroup(groupId), devId).left, true, "still out");
});

test("a person who left is not added again as a new person; the message points to the leader", async () => {
  const { groupId, bela, devId, asha } = await trip();
  await removeMember(groupId, devId, asha.id);
  await leaveGroup(groupId, bela.id);

  await assertAppError(addPersonToGroup(groupId, { name: "dev" }), ErrorCode.CONFLICT, /Dev left the group; the person who created it can add them back/);
  await assertAppError(addPersonToGroup(groupId, { email: bela.email }), ErrorCode.CONFLICT, /Bela left the group; the person who created it can add them back/);
  assert.equal((await getGroup(groupId)).members.length, 3);
});

test("a name that a member who left had is not free for somebody else", async () => {
  const { groupId, bela } = await trip();
  await leaveGroup(groupId, bela.id);
  const other = await user("Other");
  await assertAppError(addUserMember(groupId, { id: other.id, displayName: "bela" }), ErrorCode.CONFLICT, /Bela left the group/);
});

test("adding a person who is in the group still says so", async () => {
  const { groupId, bela } = await trip();
  await assertAppError(addPersonToGroup(groupId, { name: "Dev" }), ErrorCode.CONFLICT, /already has a member named "Dev"/);
  await assertAppError(addPersonToGroup(groupId, { email: bela.email }), ErrorCode.CONFLICT, /already a member/);
});

// ---------- records cannot involve someone who left ----------

test("a new expense cannot name someone who left, as payer or as participant", async () => {
  const { groupId, asha, ashaId, devId } = await trip();
  await removeMember(groupId, devId, asha.id);
  await assertAppError(dinner(groupId, devId, 1000, [[ashaId, 1000]]), ErrorCode.CONFLICT, /"Dev" left the group/);
  await assertAppError(dinner(groupId, ashaId, 1000, [[ashaId, 500], [devId, 500]]), ErrorCode.CONFLICT, /"Dev" left the group/);
  assert.equal((await listExpenses(groupId)).length, 0);
});

test("an id that is not in the group at all is still invalid input, not a conflict", async () => {
  const { groupId, ashaId } = await trip();
  await assertAppError(dinner(groupId, MISSING_ID, 1000, [[ashaId, 1000]]), ErrorCode.INVALID_INPUT, /not a member/);
});

test("a new payment cannot name someone who left, as payer or as receiver", async () => {
  const { groupId, asha, ashaId, devId } = await trip();
  await removeMember(groupId, devId, asha.id);
  await assertAppError(recordSettlement(groupId, { fromMemberId: devId, toMemberId: ashaId, amountPaise: 100 }), ErrorCode.CONFLICT, /"Dev" left the group/);
  await assertAppError(recordSettlement(groupId, { fromMemberId: ashaId, toMemberId: devId, amountPaise: 100 }), ErrorCode.CONFLICT, /"Dev" left the group/);
  assert.equal((await listSettlements(groupId)).length, 0);
});

test("an expense that names someone who left can be neither edited nor voided, and stays as it was", async () => {
  const { groupId, bela, ashaId, belaId } = await trip();
  const expense = await dinner(groupId, ashaId, 9000, [[ashaId, 4500], [belaId, 4500]]);
  await recordSettlement(groupId, { fromMemberId: belaId, toMemberId: ashaId, amountPaise: 4500 });
  await leaveGroup(groupId, bela.id);

  const edit = { description: "Dinner", payerId: ashaId, totalPaise: 9000, shares: [{ memberId: ashaId, amountPaise: 9000 }] };
  await assertAppError(updateExpense(expense.id, 1, edit), ErrorCode.CONFLICT, /"Bela" left the group/);
  await assertAppError(voidExpense(expense.id, 1), ErrorCode.CONFLICT, /"Bela" left the group/);
  const unchanged = await getExpense(expense.id);
  assert.deepEqual([unchanged.version, unchanged.voided, unchanged.history.length], [1, false, 0]);
});

test("a payment that names someone who left cannot be voided", async () => {
  const { groupId, bela, ashaId, belaId } = await trip();
  await dinner(groupId, ashaId, 9000, [[ashaId, 4500], [belaId, 4500]]);
  const payment = await recordSettlement(groupId, { fromMemberId: belaId, toMemberId: ashaId, amountPaise: 4500 });
  await leaveGroup(groupId, bela.id);
  await assertAppError(voidSettlement(payment.id), ErrorCode.CONFLICT, /"Bela" left the group/);
  assert.equal((await listSettlements(groupId)).length, 1);
});

test("records that do not involve the person who left are not affected", async () => {
  const { groupId, bela, ashaId, devId } = await trip();
  const expense = await dinner(groupId, ashaId, 6000, [[ashaId, 3000], [devId, 3000]]);
  await leaveGroup(groupId, bela.id);

  assert.equal((await updateExpense(expense.id, 1, { description: "Lunch", payerId: ashaId, totalPaise: 6000, shares: [{ memberId: ashaId, amountPaise: 3000 }, { memberId: devId, amountPaise: 3000 }] })).description, "Lunch");
  assert.equal((await voidExpense(expense.id, 2)).voided, true);
  assert.ok(await dinner(groupId, devId, 2000, [[ashaId, 1000], [devId, 1000]]));
});

test("an already voided expense or payment keeps saying 'voided', not 'left'", async () => {
  const { groupId, bela, ashaId, belaId } = await trip();
  const expense = await dinner(groupId, ashaId, 9000, [[ashaId, 4500], [belaId, 4500]]);
  const payment = await recordSettlement(groupId, { fromMemberId: belaId, toMemberId: ashaId, amountPaise: 100 });
  await voidExpense(expense.id, 1);
  await voidSettlement(payment.id);
  await leaveGroup(groupId, bela.id);
  await assertAppError(voidExpense(expense.id, 2), ErrorCode.CONFLICT, /voided/);
  await assertAppError(voidSettlement(payment.id), ErrorCode.CONFLICT, /already been voided/);
});

test("when the person is added back, their records can be changed again", async () => {
  const { groupId, asha, bela, ashaId, belaId } = await trip();
  const expense = await dinner(groupId, ashaId, 9000, [[ashaId, 4500], [belaId, 4500]]);
  await recordSettlement(groupId, { fromMemberId: belaId, toMemberId: ashaId, amountPaise: 4500 });
  await leaveGroup(groupId, bela.id);
  await addBackMember(groupId, belaId, asha.id);
  assert.equal((await voidExpense(expense.id, 1)).voided, true);
});

// ---------- deleteGroupAndRecords ----------

test("the leader deletes the group with its expenses and payments, and nothing of other groups", async () => {
  const { groupId, asha, ashaId, belaId } = await trip();
  await dinner(groupId, ashaId, 9000, [[ashaId, 4500], [belaId, 4500]]);
  await recordSettlement(groupId, { fromMemberId: belaId, toMemberId: ashaId, amountPaise: 1000 });
  const other = await createGroup("Other", ["Eve"], asha);
  const [otherAsha, eve] = other.members.map((member) => member.id);
  await dinner(other.id, otherAsha, 200, [[otherAsha, 100], [eve, 100]]);
  await recordSettlement(other.id, { fromMemberId: eve, toMemberId: otherAsha, amountPaise: 50 });

  await deleteGroupAndRecords(groupId, asha.id);

  await assertAppError(getGroup(groupId), ErrorCode.NOT_FOUND, /no group with id/);
  assert.equal(await Expense.countDocuments({ groupId }), 0);
  assert.equal(await Settlement.countDocuments({ groupId }), 0);
  assert.equal((await listExpenses(other.id)).length, 1, "the other group's expense is untouched");
  assert.equal((await listSettlements(other.id)).length, 1, "the other group's payment is untouched");
  assert.equal((await listGroups(20, asha.id)).length, 1);
});

test("only the leader can delete: another member is forbidden and nothing is deleted", async () => {
  const { groupId, bela, ashaId, belaId } = await trip();
  await dinner(groupId, ashaId, 9000, [[ashaId, 4500], [belaId, 4500]]);
  await assertAppError(deleteGroupAndRecords(groupId, bela.id), ErrorCode.FORBIDDEN, /only the person who created the group can delete it/);
  assert.ok(await getGroup(groupId));
  assert.equal((await listExpenses(groupId)).length, 1);
});

test("deleting a group that is not there, or with a malformed id, is refused", async () => {
  const { asha, groupId } = await trip();
  await assertAppError(deleteGroupAndRecords(MISSING_ID, asha.id), ErrorCode.NOT_FOUND, /no group with id/);
  await assertAppError(deleteGroupAndRecords("nope", asha.id), ErrorCode.INVALID_INPUT, /group id/);
  await assertAppError(deleteGroupAndRecords(groupId, "nope"), ErrorCode.INVALID_INPUT, /user id/);
  await deleteGroupAndRecords(groupId, asha.id);
  await assertAppError(deleteGroupAndRecords(groupId, asha.id), ErrorCode.NOT_FOUND, /no group with id/);
});

test("a group created without an account has no leader who could delete it", async () => {
  const asha = await user("Asha");
  const old = await createGroup("Old", ["A", "B"]);
  await assertAppError(deleteGroupAndRecords(old.id, asha.id), ErrorCode.FORBIDDEN, /only the person who created/);
  assert.ok(await getGroup(old.id));
});

// ---------- states the rules alone do not prevent ----------
//
// An expense recorded at the very moment someone leaves can leave them with a balance. The rules
// check the balance and mark the member in two steps, so these tests create that state directly
// (marking the member without the balance check) and look at what the rest of the code then does.

test("someone who left with a balance still outstanding is told they have left, not that they are unsettled", async () => {
  const { groupId, bela, ashaId, belaId } = await trip();
  await dinner(groupId, ashaId, 9000, [[ashaId, 4500], [belaId, 4500]]);
  await markMemberLeft(groupId, belaId);
  await assertAppError(leaveGroup(groupId, bela.id), ErrorCode.CONFLICT, /Bela has already left the group/);
});

test("the leader removing someone who has already left is told so, not that they are unsettled", async () => {
  const { groupId, asha, ashaId, belaId } = await trip();
  await dinner(groupId, ashaId, 9000, [[ashaId, 4500], [belaId, 4500]]);
  await markMemberLeft(groupId, belaId);
  await assertAppError(removeMember(groupId, belaId, asha.id), ErrorCode.CONFLICT, /Bela has already left the group/);
});

test("an expense that someone who left paid for (and is not shared with them) is frozen too", async () => {
  const { groupId, ashaId, devId } = await trip();
  const expense = await dinner(groupId, devId, 1000, [[ashaId, 1000]]); // Dev paid, Asha's share is all of it
  await markMemberLeft(groupId, devId);

  const edit = { description: "Dinner", payerId: ashaId, totalPaise: 1000, shares: [{ memberId: ashaId, amountPaise: 1000 }] };
  await assertAppError(updateExpense(expense.id, 1, edit), ErrorCode.CONFLICT, /"Dev" left the group/);
  await assertAppError(voidExpense(expense.id, 1), ErrorCode.CONFLICT, /"Dev" left the group/);
});

test("a payment made to someone who left cannot be voided either", async () => {
  const { groupId, ashaId, devId } = await trip();
  const payment = await recordSettlement(groupId, { fromMemberId: ashaId, toMemberId: devId, amountPaise: 500 });
  await markMemberLeft(groupId, devId); // as if the payment was recorded in the moment before Dev left
  await assertAppError(voidSettlement(payment.id), ErrorCode.CONFLICT, /"Dev" left the group/);
  assert.equal((await listSettlements(groupId)).length, 1, "the payment is still there");
});
