// These tests run against a real MongoDB server started just for this file
// (mongodb-memory-server). The first run downloads the server binary.

import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

import { connectToDatabase, disconnectFromDatabase } from "../src/db/connection.js";
import { Group } from "../src/db/groupModel.js";
import {
  createGroup,
  getGroup,
  listGroups,
  addMember,
  MAX_MEMBERS_PER_GROUP,
  MAX_GROUPS_PER_LIST,
} from "../src/db/groupRepository.js";
import { AppError, ErrorCode } from "../src/errors.js";
import { MAX_NAME_LENGTH } from "../src/names.js";
import { calculateNetBalances } from "../src/balances.js";
import { splitEqually } from "../src/splits.js";
import { simplifyDebts } from "../src/simplify.js";
import { makeRandom } from "./prng.js";

const HEX_ID = /^[0-9a-f]{24}$/;
const MISSING_ID = "0123456789abcdef01234567"; // well formed, never stored

let server;

before(
  async () => {
    server = await MongoMemoryServer.create();
    await connectToDatabase(server.getUri());
  },
  { timeout: 600000 }
);

afterEach(async () => {
  await Group.deleteMany({});
});

after(async () => {
  await disconnectFromDatabase();
  await server.stop();
});

// ---------- helpers ----------

async function assertRejectsWith(promise, code, messagePattern) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof AppError, `expected an AppError, got ${error}`);
    assert.equal(error.code, code);
    assert.match(error.message, messagePattern);
    return true;
  });
}

function memberNames(group) {
  return group.members.map((member) => member.name);
}

function manyNames(count) {
  const names = [];
  for (let number = 1; number <= count; number++) {
    names.push(`member ${number}`);
  }
  return names;
}

// ---------- createGroup ----------

test("createGroup stores the group and returns a plain object with string ids", async () => {
  const group = await createGroup("Goa trip", ["Asha", "Bela", "Chirag"]);

  assert.match(group.id, HEX_ID);
  assert.equal(group.name, "Goa trip");
  assert.deepEqual(memberNames(group), ["Asha", "Bela", "Chirag"]);
  for (const member of group.members) {
    assert.match(member.id, HEX_ID);
    assert.deepEqual(Object.keys(member).sort(), ["hidden", "id", "left", "leftAt", "name", "userId"]);
    assert.deepEqual([member.left, member.leftAt, member.hidden], [false, null, false], "nobody has left a new group");
    assert.equal(member.userId, null, "members created from names alone are not linked to an account");
  }
  assert.equal(group.createdBy, null, "a group created without an account has no creator");
  assert.equal(new Set(group.members.map((member) => member.id)).size, 3, "member ids are distinct");
  assert.ok(group.createdAt instanceof Date);
  assert.ok(group.updatedAt instanceof Date);
});

test("createGroup returns plain objects, not Mongoose documents", async () => {
  const group = await createGroup("Plain", ["A"]);
  assert.equal(Object.getPrototypeOf(group), Object.prototype);
  assert.equal(Object.getPrototypeOf(group.members), Array.prototype);
  assert.equal(Object.getPrototypeOf(group.members[0]), Object.prototype);
  assert.deepEqual(Object.keys(group).sort(), ["createdAt", "createdBy", "id", "members", "name", "updatedAt"]);
});

test("createGroup trims names and keeps the capitals the user typed", async () => {
  const group = await createGroup("  Flat 4B  ", ["  Asha ", "bela"]);
  assert.equal(group.name, "Flat 4B");
  assert.deepEqual(memberNames(group), ["Asha", "bela"]);
});

test("what createGroup returns is what getGroup reads back", async () => {
  const created = await createGroup("Round trip", ["Asha", "Bela"]);
  const read = await getGroup(created.id);
  assert.deepEqual(read, created);
});

test("createGroup keeps the order of the member names", async () => {
  const group = await createGroup("Order", ["z", "m", "a"]);
  assert.deepEqual(memberNames(group), ["z", "m", "a"]);
});

test("createGroup accepts one member and exactly the maximum number of members", async () => {
  assert.equal((await createGroup("Solo", ["Only"])).members.length, 1);
  assert.equal((await createGroup("Full", manyNames(MAX_MEMBERS_PER_GROUP))).members.length, MAX_MEMBERS_PER_GROUP);
});

test("createGroup rejects bad group names", async () => {
  for (const bad of [undefined, null, 5, "", "   ", "a".repeat(MAX_NAME_LENGTH + 1), "tab\there"]) {
    await assertRejectsWith(createGroup(bad, ["A"]), ErrorCode.INVALID_INPUT, /group name/);
  }
});

test("createGroup rejects a missing, empty or oversized member list", async () => {
  for (const bad of [undefined, null, "Asha", [], {}]) {
    await assertRejectsWith(createGroup("G", bad), ErrorCode.INVALID_INPUT, /non-empty array of member names/);
  }
  await assertRejectsWith(
    createGroup("G", manyNames(MAX_MEMBERS_PER_GROUP + 1)),
    ErrorCode.INVALID_INPUT,
    /at most 50 members/
  );
});

test("createGroup rejects bad member names", async () => {
  for (const bad of [undefined, null, 7, "", "  ", "a".repeat(MAX_NAME_LENGTH + 1)]) {
    await assertRejectsWith(createGroup("G", ["Asha", bad]), ErrorCode.INVALID_INPUT, /member name/);
  }
});

test("createGroup rejects the same member name twice, ignoring capitals and spaces", async () => {
  await assertRejectsWith(createGroup("G", ["Asha", "Bela", "Asha"]), ErrorCode.INVALID_INPUT, /more than once: "Asha"/);
  await assertRejectsWith(createGroup("G", ["Asha", " ASHA "]), ErrorCode.INVALID_INPUT, /more than once/);
});

test("a rejected createGroup stores nothing", async () => {
  await assertRejectsWith(createGroup("G", ["A", "a"]), ErrorCode.INVALID_INPUT, /more than once/);
  assert.equal(await Group.countDocuments(), 0);
});

test("the same group name may be used by different groups", async () => {
  const first = await createGroup("Trip", ["A"]);
  const second = await createGroup("Trip", ["A"]);
  assert.notEqual(first.id, second.id);
  assert.equal(await Group.countDocuments(), 2);
});

test("the stored document has the shape the schema promises (lower-case key per member)", async () => {
  const created = await createGroup("Shape", ["Asha"]);
  const raw = await Group.collection.findOne({});
  assert.equal(String(raw._id), created.id);
  assert.equal(raw.members.length, 1);
  assert.equal(raw.members[0].name, "Asha");
  assert.equal(raw.members[0].nameKey, "asha");
  assert.equal(String(raw.members[0]._id), created.members[0].id);
});

test("the model itself refuses a group without a name (second line of defence)", async () => {
  await assert.rejects(Group.create({ members: [] }), /name.*required/i);
});

test("the model itself refuses a member without a name key", async () => {
  await assert.rejects(Group.create({ name: "G", members: [{ name: "Asha" }] }), /nameKey.*required/i);
});

// ---------- getGroup ----------

test("getGroup returns a group that exists", async () => {
  const created = await createGroup("Find me", ["A", "B"]);
  assert.deepEqual(await getGroup(created.id), created);
});

test("getGroup says not_found for a well-formed id that is not stored", async () => {
  await assertRejectsWith(getGroup(MISSING_ID), ErrorCode.NOT_FOUND, /no group with id/);
});

test("getGroup says invalid_input for malformed ids", async () => {
  // Only text of exactly 24 hex characters is an id here: not 12 characters, not a number,
  // and not an ObjectId object or a Buffer (which the library's own check would accept).
  for (const bad of ["abc", "", "123456789012", "0123456789abcdef0123456", "0123456789abcdef012345678", "g123456789abcdef01234567", undefined, null, 42, {}, Buffer.alloc(12), new mongoose.Types.ObjectId()]) {
    await assertRejectsWith(getGroup(bad), ErrorCode.INVALID_INPUT, /24-character hex string/);
  }
});

test("getGroup accepts the id in upper case", async () => {
  const created = await createGroup("Case", ["A"]);
  const read = await getGroup(created.id.toUpperCase());
  assert.equal(read.id, created.id);
});

// ---------- listGroups ----------

test("listGroups returns nothing when there are no groups", async () => {
  assert.deepEqual(await listGroups(), []);
});

test("listGroups returns the newest group first", async () => {
  const first = await createGroup("one", ["A"]);
  const second = await createGroup("two", ["A"]);
  const third = await createGroup("three", ["A"]);
  const listed = await listGroups();
  assert.deepEqual(listed.map((group) => group.id), [third.id, second.id, first.id]);
  assert.deepEqual(listed[0], third);
});

test("listGroups honours the limit and checks it", async () => {
  for (let number = 1; number <= 5; number++) {
    await createGroup(`g${number}`, ["A"]);
  }
  assert.equal((await listGroups(2)).length, 2);
  assert.equal((await listGroups(1))[0].name, "g5");
  assert.equal((await listGroups(MAX_GROUPS_PER_LIST)).length, 5);

  for (const bad of [0, -1, 1.5, MAX_GROUPS_PER_LIST + 1, "5", null, NaN]) {
    await assertRejectsWith(listGroups(bad), ErrorCode.INVALID_INPUT, /limit must be a whole number from 1 to 100/);
  }
});

test("listGroups uses a default limit of 20", async () => {
  for (let number = 1; number <= 22; number++) {
    await createGroup(`g${number}`, ["A"]);
  }
  assert.equal((await listGroups()).length, 20);
});

// ---------- addMember ----------

test("addMember appends the member and returns the updated group", async () => {
  const created = await createGroup("G", ["Asha"]);
  const updated = await addMember(created.id, "Bela");

  assert.deepEqual(memberNames(updated), ["Asha", "Bela"]);
  assert.equal(updated.members[0].id, created.members[0].id, "existing member id is unchanged");
  assert.match(updated.members[1].id, HEX_ID);
  assert.notEqual(updated.members[1].id, created.members[0].id);
  assert.equal(updated.id, created.id);
  assert.ok(updated.updatedAt >= created.updatedAt);
});

test("addMember persists the change", async () => {
  const created = await createGroup("G", ["Asha"]);
  const updated = await addMember(created.id, "  Bela ");
  const read = await getGroup(created.id);
  assert.deepEqual(read, updated);
  assert.deepEqual(memberNames(read), ["Asha", "Bela"]);
});

test("addMember refuses a name already used in the group, ignoring capitals", async () => {
  const created = await createGroup("G", ["Asha"]);
  for (const sameName of ["Asha", "asha", " ASHA "]) {
    await assertRejectsWith(addMember(created.id, sameName), ErrorCode.CONFLICT, /already has a member named/);
  }
  assert.deepEqual(memberNames(await getGroup(created.id)), ["Asha"]);
});

test("the same member name may be used in different groups", async () => {
  const first = await createGroup("G1", ["Asha"]);
  const second = await createGroup("G2", ["Bela"]);
  const updated = await addMember(second.id, "Asha");
  assert.deepEqual(memberNames(updated), ["Bela", "Asha"]);
  assert.deepEqual(memberNames(await getGroup(first.id)), ["Asha"]);
});

test("addMember refuses when the group is full, and accepts the last free place", async () => {
  const created = await createGroup("G", manyNames(MAX_MEMBERS_PER_GROUP - 1));
  const full = await addMember(created.id, "the last one");
  assert.equal(full.members.length, MAX_MEMBERS_PER_GROUP);
  await assertRejectsWith(addMember(created.id, "one too many"), ErrorCode.CONFLICT, /already has 50 members/);
  assert.equal((await getGroup(created.id)).members.length, MAX_MEMBERS_PER_GROUP);
});

test("addMember says not_found for a group that does not exist", async () => {
  await assertRejectsWith(addMember(MISSING_ID, "Asha"), ErrorCode.NOT_FOUND, /no group with id/);
});

test("addMember checks the id and the name before touching the database", async () => {
  await assertRejectsWith(addMember("nope", "Asha"), ErrorCode.INVALID_INPUT, /24-character hex string/);
  const created = await createGroup("G", ["Asha"]);
  for (const bad of [undefined, null, 3, "", "   ", "a".repeat(MAX_NAME_LENGTH + 1)]) {
    await assertRejectsWith(addMember(created.id, bad), ErrorCode.INVALID_INPUT, /member name/);
  }
});

test("a failed addMember changes nothing", async () => {
  const created = await createGroup("G", ["Asha"]);
  await assertRejectsWith(addMember(created.id, "asha"), ErrorCode.CONFLICT, /already has/);
  assert.deepEqual(await getGroup(created.id), created);
});

// ---------- concurrency: the point of the atomic update ----------

test("ten simultaneous requests to add the same name: exactly one succeeds", async () => {
  const created = await createGroup("Race", ["Asha"]);
  const attempts = [];
  for (let number = 0; number < 10; number++) {
    attempts.push(addMember(created.id, number % 2 === 0 ? "Bela" : "BELA"));
  }
  const results = await Promise.allSettled(attempts);

  const succeeded = results.filter((result) => result.status === "fulfilled");
  const failed = results.filter((result) => result.status === "rejected");
  assert.equal(succeeded.length, 1);
  assert.equal(failed.length, 9);
  for (const result of failed) {
    assert.ok(result.reason instanceof AppError);
    assert.equal(result.reason.code, ErrorCode.CONFLICT);
  }
  assert.equal((await getGroup(created.id)).members.length, 2);
});

test("ten simultaneous requests for the last five places: exactly five succeed", async () => {
  const created = await createGroup("Capacity", manyNames(MAX_MEMBERS_PER_GROUP - 5));
  const attempts = [];
  for (let number = 0; number < 10; number++) {
    attempts.push(addMember(created.id, `newcomer ${number}`));
  }
  const results = await Promise.allSettled(attempts);

  assert.equal(results.filter((result) => result.status === "fulfilled").length, 5);
  for (const result of results.filter((item) => item.status === "rejected")) {
    assert.equal(result.reason.code, ErrorCode.CONFLICT);
    assert.match(result.reason.message, /already has 50 members/);
  }
  const final = await getGroup(created.id);
  assert.equal(final.members.length, MAX_MEMBERS_PER_GROUP);
  assert.equal(new Set(final.members.map((member) => member.id)).size, MAX_MEMBERS_PER_GROUP);
});

test("simultaneous adds of different names all succeed and none is lost", async () => {
  const created = await createGroup("Parallel", ["Asha"]);
  const names = ["b", "c", "d", "e", "f", "g"];
  await Promise.all(names.map((name) => addMember(created.id, name)));
  const final = await getGroup(created.id);
  assert.deepEqual(memberNames(final).slice(1).sort(), names);
});

// ---------- the layers fit together ----------

test("member ids from a stored group work as memberId in balances and settlements", async () => {
  const group = await createGroup("Dinner", ["Asha", "Bela", "Chirag"]);
  const [asha, bela, chirag] = group.members.map((member) => member.id);
  const memberIds = [asha, bela, chirag];

  const expenses = [
    { payerId: asha, totalPaise: 9000, shares: splitEqually(9000, memberIds) },
    { payerId: bela, totalPaise: 1000, shares: splitEqually(1000, [asha, bela]) },
  ];
  const balances = calculateNetBalances(memberIds, expenses);
  assert.deepEqual(balances.map((entry) => entry.balancePaise), [5500, -2500, -3000]);

  const payments = simplifyDebts(balances);
  assert.deepEqual(payments, [
    { fromMemberId: chirag, toMemberId: asha, amountPaise: 3000 },
    { fromMemberId: bela, toMemberId: asha, amountPaise: 2500 },
  ]);
});

// ---------- random (seeded) round trips ----------

test("random valid names survive a trip through the database unchanged (deterministic seed)", async () => {
  const random = makeRandom(8080);
  const letters = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789.-_é";
  for (let run = 0; run < 40; run++) {
    const memberCount = random.nextInt(1, 12);
    const names = [];
    const seenKeys = new Set();
    while (names.length < memberCount) {
      const length = random.nextInt(1, 30);
      let name = "";
      for (let index = 0; index < length; index++) {
        name += letters[random.nextInt(0, letters.length - 1)];
      }
      const trimmed = name.trim();
      if (trimmed === "" || seenKeys.has(trimmed.toLowerCase())) continue;
      seenKeys.add(trimmed.toLowerCase());
      names.push(trimmed);
    }

    const created = await createGroup(`group ${run}`, names);
    const read = await getGroup(created.id);
    assert.deepEqual(memberNames(read), names, `run ${run}`);
    assert.deepEqual(read, created, `run ${run}`);
  }
});
