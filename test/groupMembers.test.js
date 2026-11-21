// Groups that belong to accounts: the creator, linked members, listing a user's groups, adding a
// registered user, and the membership rule. Against a real MongoDB server started for this file.

import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";

import { startTestDatabase, stopTestDatabase, emptyAllCollections } from "./dbHarness.js";
import { createGroup, getGroup, listGroups, addMember, addUserMember, MAX_MEMBERS_PER_GROUP } from "../src/db/groupRepository.js";
import { createUser } from "../src/db/userRepository.js";
import { addPersonToGroup, isMember } from "../src/membership.js";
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

// ---------- creating a group as a user ----------

test("createGroup with a creator makes the creator the first member, linked to their account", async () => {
  const asha = await user("Asha");
  const group = await createGroup("Goa trip", ["Bela", "Chirag"], asha);

  assert.deepEqual(group.members.map((member) => member.name), ["Asha", "Bela", "Chirag"]);
  assert.deepEqual(group.members.map((member) => member.userId), [asha.id, null, null]);
  assert.equal(group.createdBy, asha.id);
  assert.deepEqual((await getGroup(group.id)), group, "what is stored is what was returned");
});

test("with a creator the list of other people may be left out or empty", async () => {
  const asha = await user("Asha");
  for (const others of [undefined, []]) {
    const group = await createGroup("Solo", others, asha);
    assert.deepEqual(group.members.map((member) => member.name), ["Asha"]);
  }
});

test("with a creator, the other people must be a list; without one a non-empty list is still required", async () => {
  const asha = await user("Asha");
  await assertAppError(createGroup("G", "Bela", asha), ErrorCode.INVALID_INPUT, /must be an array/);
  await assertAppError(createGroup("G", null, asha), ErrorCode.INVALID_INPUT, /must be an array/);
  await assertAppError(createGroup("G", [], null), ErrorCode.INVALID_INPUT, /non-empty array/);
  await assertAppError(createGroup("G", undefined, null), ErrorCode.INVALID_INPUT, /non-empty array/);
});

test("the creator's name counts among the names: no other member may have it (any capitals)", async () => {
  const asha = await user("Asha");
  await assertAppError(createGroup("G", ["asha"], asha), ErrorCode.INVALID_INPUT, /more than once/);
  await assertAppError(createGroup("G", ["Bela", "BELA"], asha), ErrorCode.INVALID_INPUT, /more than once/);
});

test("the creator counts towards the size limit of a group", async () => {
  const asha = await user("Asha");
  const others = Array.from({ length: MAX_MEMBERS_PER_GROUP - 1 }, (_, number) => `member ${number}`);
  const full = await createGroup("Full", others, asha);
  assert.equal(full.members.length, MAX_MEMBERS_PER_GROUP);
  await assertAppError(createGroup("Too many", [...others, "one more"], asha), ErrorCode.INVALID_INPUT, /at most 50 members/);
});

test("a group created without an account has no creator and linked nobody (the old way still works)", async () => {
  const group = await createGroup("Legacy", ["Asha", "Bela"]);
  assert.equal(group.createdBy, null);
  assert.deepEqual(group.members.map((member) => member.userId), [null, null]);
});

// ---------- listing a user's groups ----------

test("listGroups with a user lists only the groups that user is a member of, newest first", async () => {
  const asha = await user("Asha");
  const bela = await user("Bela");
  const ashasOwn = await createGroup("Asha's", ["Dev"], asha);
  const belasOwn = await createGroup("Bela's", [], bela);
  const shared = await createGroup("Shared", [], asha);
  await addUserMember(shared.id, bela);

  assert.deepEqual((await listGroups(20, asha.id)).map((group) => group.id), [shared.id, ashasOwn.id]);
  assert.deepEqual((await listGroups(20, bela.id)).map((group) => group.id), [shared.id, belasOwn.id]);
});

test("a name in a group is not a membership: a member who is only a name never opens a group", async () => {
  const asha = await user("Asha");
  const bela = await user("Bela"); // an account called Bela
  await createGroup("G", ["Bela"], asha); // ...and a group with a member who is only the name "Bela"
  assert.deepEqual(await listGroups(20, bela.id), []);
});

test("listGroups with a user who is in no group gives an empty list; a malformed user id is refused", async () => {
  const asha = await user("Asha");
  await createGroup("Someone else's", ["Dev"], await user("Bela"));
  assert.deepEqual(await listGroups(20, asha.id), []);
  await assertAppError(listGroups(20, "abc"), ErrorCode.INVALID_INPUT, /user id/);
});

test("the limit still applies to a user's list", async () => {
  const asha = await user("Asha");
  for (const name of ["a", "b", "c"]) await createGroup(name, [], asha);
  assert.deepEqual((await listGroups(2, asha.id)).map((group) => group.name), ["c", "b"]);
});

test("listGroups without a user still lists every group (for code that has no user, such as tests)", async () => {
  await createGroup("One", ["A"]);
  await createGroup("Two", [], await user("Asha"));
  assert.equal((await listGroups()).length, 2);
});

// ---------- adding a registered user ----------

test("addUserMember adds the user, linked, under their display name", async () => {
  const asha = await user("Asha");
  const bela = await user("Bela");
  const group = await createGroup("G", [], asha);

  const updated = await addUserMember(group.id, bela);
  assert.deepEqual(updated.members.map((member) => [member.name, member.userId]), [["Asha", asha.id], ["Bela", bela.id]]);
  assert.deepEqual(await getGroup(group.id), updated);
});

test("addUserMember refuses a user who is already in the group, a name that is taken, a full group and an unknown group", async () => {
  const asha = await user("Asha");
  const bela = await user("Bela");
  const group = await createGroup("G", ["Bela"], asha); // a member who is only the name "Bela"

  await assertAppError(addUserMember(group.id, asha), ErrorCode.CONFLICT, /Asha is already a member/);
  await assertAppError(addUserMember(group.id, bela), ErrorCode.CONFLICT, /already has a member named "Bela"/);
  await assertAppError(addUserMember(MISSING_ID, asha), ErrorCode.NOT_FOUND, /no group with id/);
  await assertAppError(addUserMember("abc", asha), ErrorCode.INVALID_INPUT, /group id/);

  const crowded = await createGroup("Crowded", Array.from({ length: MAX_MEMBERS_PER_GROUP - 1 }, (_, n) => `m${n}`), asha);
  await assertAppError(addUserMember(crowded.id, bela), ErrorCode.CONFLICT, /already has 50 members/);
});

test("ten simultaneous attempts to add the same user: exactly one succeeds", async () => {
  const asha = await user("Asha");
  const bela = await user("Bela");
  const group = await createGroup("G", [], asha);
  const results = await Promise.allSettled(Array.from({ length: 10 }, () => addUserMember(group.id, bela)));
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal((await getGroup(group.id)).members.length, 2);
});

// ---------- the membership rule and adding a person by name or email ----------

test("isMember is true only for an account that is linked to the group", async () => {
  const asha = await user("Asha");
  const bela = await user("Bela");
  const group = await createGroup("G", ["Bela"], asha);
  assert.equal(isMember(group, asha.id), true);
  assert.equal(isMember(group, bela.id), false, "a member called Bela is not the account Bela");
  assert.equal(isMember(group, MISSING_ID), false);
  assert.equal(isMember(group, null), false, "a member without an account does not match a null user");
});

test("addPersonToGroup by name adds someone without an account", async () => {
  const asha = await user("Asha");
  const group = await createGroup("G", [], asha);
  const updated = await addPersonToGroup(group.id, { name: " Dev " });
  assert.deepEqual(updated.members.map((member) => [member.name, member.userId]), [["Asha", asha.id], ["Dev", null]]);
});

test("addPersonToGroup by email adds the registered user, linked; any capitals in the address", async () => {
  const asha = await user("Asha");
  const bela = await user("Bela");
  const group = await createGroup("G", [], asha);
  const updated = await addPersonToGroup(group.id, { email: "  BELA@example.com" });
  assert.equal(updated.members[1].userId, bela.id);
  assert.equal(updated.members[1].name, "Bela");
});

test("addPersonToGroup by email for an address nobody registered says so", async () => {
  const group = await createGroup("G", [], await user("Asha"));
  await assertAppError(addPersonToGroup(group.id, { email: "nobody@example.com" }), ErrorCode.NOT_FOUND, /nobody has registered with that email address/);
});

test("addPersonToGroup needs exactly one of name and email", async () => {
  const group = await createGroup("G", [], await user("Asha"));
  await assertAppError(addPersonToGroup(group.id, {}), ErrorCode.INVALID_INPUT, /either a name or an email address/);
  await assertAppError(addPersonToGroup(group.id, { name: "Dev", email: "dev@example.com" }), ErrorCode.INVALID_INPUT, /either a name or an email address/);
});

test("addPersonToGroup passes the repositories' refusals on (bad name, bad email, duplicate)", async () => {
  const asha = await user("Asha");
  const group = await createGroup("G", [], asha);
  await assertAppError(addPersonToGroup(group.id, { name: "" }), ErrorCode.INVALID_INPUT, /must not be empty/);
  await assertAppError(addPersonToGroup(group.id, { email: "nonsense" }), ErrorCode.INVALID_INPUT, /name@example\.com/);
  await assertAppError(addPersonToGroup(group.id, { email: "asha@example.com" }), ErrorCode.CONFLICT, /already a member/);
  await assertAppError(addPersonToGroup(group.id, { name: "ASHA" }), ErrorCode.CONFLICT, /already has a member named/);
  await addMember(group.id, "Dev");
});
