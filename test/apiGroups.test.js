// Group and member endpoints, tested over real HTTP against a real MongoDB.

import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";

import { startApiTest, stopApiTest, emptyAllCollections, createGroupViaApi } from "./apiHarness.js";

const HEX_ID = /^[0-9a-f]{24}$/;
const MISSING_ID = "0123456789abcdef01234567";

let running;
let call;

before(async () => {
  running = await startApiTest();
  call = running.call;
}, { timeout: 600000 });

afterEach(async () => {
  await emptyAllCollections();
});

after(async () => {
  await stopApiTest(running);
});

function assertError(response, status, code, messagePattern) {
  assert.equal(response.status, status, response.text);
  assert.deepEqual(Object.keys(response.body), ["error"]);
  assert.deepEqual(Object.keys(response.body.error).sort(), ["code", "message"]);
  assert.equal(response.body.error.code, code);
  assert.match(response.body.error.message, messagePattern);
}

test("POST /groups creates a group: 201, a Location header and the group as JSON; the caller is its first member", async () => {
  const response = await call("POST", "/groups", { name: "  Goa trip ", memberNames: [" Bela"] });

  assert.equal(response.status, 201);
  assert.match(response.headers.get("content-type"), /^application\/json/);
  const group = response.body;
  assert.match(group.id, HEX_ID);
  assert.equal(response.headers.get("location"), `/groups/${group.id}`);
  assert.equal(group.name, "Goa trip");
  assert.deepEqual(group.members.map((member) => member.name), ["Asha", "Bela"]);
  for (const member of group.members) {
    assert.match(member.id, HEX_ID);
    assert.deepEqual(Object.keys(member).sort(), ["hidden", "id", "left", "leftAt", "name", "userId"]);
    assert.equal(member.left, false);
    assert.equal(member.leftAt, null);
    assert.equal(member.hidden, false);
  }
  assert.deepEqual(Object.keys(group).sort(), ["createdAt", "createdBy", "id", "members", "name", "updatedAt"]);

  // the caller is the creator and the first member, linked to their account; the others are only names
  assert.equal(group.createdBy, running.user.id);
  assert.equal(group.members[0].userId, running.user.id);
  assert.equal(group.members[1].userId, null);
});

test("POST /groups: the list of other people may be left out or empty (the caller is then the only member)", async () => {
  for (const body of [{ name: "Solo" }, { name: "Solo", memberNames: [] }]) {
    const response = await call("POST", "/groups", body);
    assert.equal(response.status, 201, response.text);
    assert.deepEqual(response.body.members.map((member) => member.name), ["Asha"]);
  }
});

test("dates are sent as ISO 8601 text", async () => {
  const { group } = await createGroupViaApi(call);
  for (const value of [group.createdAt, group.updatedAt]) {
    assert.equal(typeof value, "string");
    assert.equal(new Date(value).toISOString(), value);
  }
});

test("no response leaks storage details (_id, __v, nameKey)", async () => {
  const { group } = await createGroupViaApi(call);
  const responses = [
    await call("GET", `/groups/${group.id}`),
    await call("GET", "/groups"),
    await call("POST", `/groups/${group.id}/members`, { name: "Dina" }),
  ];
  for (const response of responses) {
    assert.doesNotMatch(response.text, /_id|__v|nameKey/);
  }
});

test("GET /groups/:groupId returns the group that was created", async () => {
  const { group } = await createGroupViaApi(call);
  const response = await call("GET", `/groups/${group.id}`);
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, group);
});

test("GET /groups/:groupId: 404 for an unknown group, 400 for a malformed id", async () => {
  assertError(await call("GET", `/groups/${MISSING_ID}`), 404, "not_found", /no group with id/);
  for (const bad of ["abc", "123456789012", "0123456789abcdef0123456", "zzzzzzzzzzzzzzzzzzzzzzzz"]) {
    assertError(await call("GET", `/groups/${bad}`), 400, "invalid_input", /24-character hex string/);
  }
});

test("POST /groups: invalid input gives 400 with the error shape", async () => {
  assertError(await call("POST", "/groups", { memberNames: ["A"] }), 400, "invalid_input", /group name must be a string/);
  assertError(await call("POST", "/groups", { name: "G", memberNames: "Bela" }), 400, "invalid_input", /must be an array/);
  assertError(await call("POST", "/groups", { name: "G", memberNames: ["A", "a"] }), 400, "invalid_input", /more than once/);
  assertError(await call("POST", "/groups", { name: "G", memberNames: ["asha"] }), 400, "invalid_input", /more than once/); // the caller is already "Asha"
  assertError(await call("POST", "/groups", { name: "   ", memberNames: ["A"] }), 400, "invalid_input", /must not be empty/);
  assertError(await call("POST", "/groups", { name: "G", memberNames: [5] }), 400, "invalid_input", /member name must be a string/);
});

test("POST /groups ignores properties it does not know, such as a client-supplied id", async () => {
  const response = await call("POST", "/groups", {
    name: "G",
    memberNames: ["A"],
    id: "x",
    createdAt: "2000-01-01",
    members: [],
    createdBy: "0123456789abcdef01234567",
  });
  assert.equal(response.status, 201);
  assert.match(response.body.id, HEX_ID);
  assert.notEqual(response.body.createdAt, "2000-01-01");
  assert.equal(response.body.members.length, 2); // the caller and "A"
  assert.equal(response.body.createdBy, running.user.id, "the creator is the caller, whatever the body says");
});

test("GET /groups lists the newest group first, inside an object", async () => {
  const first = (await createGroupViaApi(call, "one")).group;
  const second = (await createGroupViaApi(call, "two")).group;
  const response = await call("GET", "/groups");
  assert.equal(response.status, 200);
  assert.deepEqual(Object.keys(response.body), ["groups"]);
  assert.deepEqual(response.body.groups.map((group) => group.id), [second.id, first.id]);
});

test("GET /groups?limit= limits the list and checks the value", async () => {
  for (const name of ["a", "b", "c"]) await createGroupViaApi(call, name);
  assert.equal((await call("GET", "/groups?limit=2")).body.groups.length, 2);
  assert.equal((await call("GET", "/groups?limit=1")).body.groups[0].name, "c");

  for (const bad of ["0", "101", "abc", "-1", "1.5", "", "5&limit=6"]) {
    const response = await call("GET", `/groups?limit=${bad}`);
    assertError(response, 400, "invalid_input", /limit must be a whole number/);
  }
});

test("POST /groups/:groupId/members adds a member: 201 and the updated group", async () => {
  const { group } = await createGroupViaApi(call);
  const response = await call("POST", `/groups/${group.id}/members`, { name: " Dina " });
  assert.equal(response.status, 201);
  assert.deepEqual(response.body.members.map((member) => member.name), ["Asha", "Bela", "Chirag", "Dina"]);
  assert.equal(response.body.members[0].id, group.members[0].id, "existing ids stay the same");
  assert.deepEqual((await call("GET", `/groups/${group.id}`)).body, response.body);
});

test("POST /groups/:groupId/members: duplicate name is 409, unknown group 404, bad id or name 400", async () => {
  const { group } = await createGroupViaApi(call);
  assertError(await call("POST", `/groups/${group.id}/members`, { name: "ASHA" }), 409, "conflict", /already has a member named/);
  assertError(await call("POST", `/groups/${MISSING_ID}/members`, { name: "Dina" }), 404, "not_found", /no group/);
  assertError(await call("POST", "/groups/nope/members", { name: "Dina" }), 400, "invalid_input", /group id/);
  assertError(await call("POST", `/groups/${group.id}/members`, {}), 400, "invalid_input", /either a name or an email address/);
  assertError(await call("POST", `/groups/${group.id}/members`, { name: 5 }), 400, "invalid_input", /member name must be a string/);
  assertError(await call("POST", `/groups/${group.id}/members`, { name: "" }), 400, "invalid_input", /must not be empty/);
});

test("ten simultaneous requests to add the same member over HTTP: exactly one 201, nine 409", async () => {
  const { group } = await createGroupViaApi(call);
  const responses = await Promise.all(
    Array.from({ length: 10 }, (_, index) => call("POST", `/groups/${group.id}/members`, { name: index % 2 ? "Dina" : "DINA" }))
  );
  assert.equal(responses.filter((response) => response.status === 201).length, 1);
  assert.equal(responses.filter((response) => response.status === 409).length, 9);
  assert.equal((await call("GET", `/groups/${group.id}`)).body.members.length, 4);
});
