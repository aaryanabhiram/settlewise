// How the API reports problems: malformed requests, unknown routes, failures of
// our own, response headers, and a seeded robustness test with random bodies.

import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";

import { startApiTest, stopApiTest, emptyAllCollections, createGroupViaApi } from "./apiHarness.js";
import { Group } from "../src/db/groupModel.js";
import { splitEqually } from "../src/splits.js";
import { makeRandom } from "./prng.js";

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
  assert.match(response.headers.get("content-type"), /^application\/json/);
  assert.deepEqual(Object.keys(response.body), ["error"]);
  assert.deepEqual(Object.keys(response.body.error).sort(), ["code", "message"]);
  assert.equal(response.body.error.code, code);
  assert.match(response.body.error.message, messagePattern);
}

// ---------- bodies that cannot be used ----------

test("a body that is not valid JSON is 400 invalid_input", async () => {
  for (const rawBody of ['{"name":', "{name: 'x'}", "not json at all", '{"a":1,}', "{'a':1}"]) {
    assertError(await call("POST", "/groups", undefined, { rawBody }), 400, "invalid_input", /request body is not valid JSON/);
  }
});

test("a JSON body that is not an object is refused", async () => {
  // top-level numbers, text and null are refused by the JSON reader; arrays by our own check
  for (const rawBody of ["5", '"text"', "null", "true"]) {
    assertError(await call("POST", "/groups", undefined, { rawBody }), 400, "invalid_input", /request body is not valid JSON/);
  }
  assertError(await call("POST", "/groups", undefined, { rawBody: "[1,2]" }), 400, "invalid_input", /request body must be a JSON object/);
  assertError(await call("POST", "/groups", undefined, { rawBody: "[]" }), 400, "invalid_input", /request body must be a JSON object/);
});

test("a request with no body, or a body that is not sent as JSON, is 400", async () => {
  assertError(await call("POST", "/groups"), 400, "invalid_input", /request body must be a JSON object/);
  assertError(
    await call("POST", "/groups", undefined, { rawBody: '{"name":"G","memberNames":["A"]}', headers: { "Content-Type": "text/plain" } }),
    400, "invalid_input", /request body must be a JSON object/
  );
});

test("an empty body sent as JSON is read as {} and then fails the field checks with 400", async () => {
  assertError(await call("POST", "/groups", undefined, { rawBody: "" }), 400, "invalid_input", /group name must be a string/);
});

test("a body over 100 kB is 413 payload_too_large", async () => {
  const big = JSON.stringify({ name: "G", memberNames: ["A"], padding: "x".repeat(150 * 1024) });
  assertError(await call("POST", "/groups", undefined, { rawBody: big }), 413, "payload_too_large", /too large/);
});

test("a body just under the limit is accepted", async () => {
  const body = JSON.stringify({ name: "G", memberNames: ["A"], padding: "x".repeat(90 * 1024) });
  const response = await call("POST", "/groups", undefined, { rawBody: body });
  assert.equal(response.status, 201);
});

test("a body declared in a charset other than UTF-8 is 415 unsupported_media_type", async () => {
  const response = await call("POST", "/groups", undefined, {
    rawBody: '{"name":"G","memberNames":["A"]}',
    headers: { "Content-Type": "application/json; charset=latin1" },
  });
  assertError(response, 415, "unsupported_media_type", /not supported/);
});

test("a body declared as UTF-8 is accepted", async () => {
  const response = await call("POST", "/groups", undefined, {
    rawBody: '{"name":"Café","memberNames":["Zoë"]}',
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
  assert.equal(response.status, 201, response.text);
  assert.equal(response.body.name, "Café");
});

test('a "__proto__" key in the body is just data and does not change Object.prototype', async () => {
  const rawBody = '{"name":"G","memberNames":["A"],"__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted":"yes"}}}';
  const response = await call("POST", "/groups", undefined, { rawBody });
  assert.equal(response.status, 201, response.text);
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.polluted, undefined);
});

// ---------- routes that do not exist ----------

test("an unknown path is 404 not_found in the same error shape", async () => {
  assertError(await call("GET", "/nope"), 404, "not_found", /there is no route for GET \/nope/);
  assertError(await call("GET", "/groups/abc/unknown"), 404, "not_found", /there is no route/);
});

test("a method a route does not offer is also 404 not_found", async () => {
  const { group } = await createGroupViaApi(call);
  assertError(await call("PATCH", `/groups/${group.id}`, {}), 404, "not_found", /there is no route for PATCH/);
  assertError(await call("PUT", "/groups", {}), 404, "not_found", /there is no route for PUT \/groups/);
  assertError(await call("POST", "/health", {}), 404, "not_found", /there is no route/);
});

// ---------- our own failures ----------

test("an unexpected failure is a generic 500 and the details stay in the log", async () => {
  const originalFind = Group.find;
  const originalError = console.error;
  const logged = [];
  Group.find = () => {
    throw new Error("boom: secret database detail");
  };
  console.error = (...args) => logged.push(args);
  try {
    const response = await call("GET", "/groups");
    assertError(response, 500, "internal_error", /^internal server error$/);
    assert.doesNotMatch(response.text, /boom|secret/);
  } finally {
    Group.find = originalFind;
    console.error = originalError;
  }
  assert.equal(logged.length, 1);
  assert.match(String(logged[0][0].message), /boom: secret database detail/);

  assert.equal((await call("GET", "/groups")).status, 200, "the server keeps working afterwards");
});

// ---------- headers ----------

test("responses are JSON, are not cacheable, and do not announce the framework", async () => {
  const { group } = await createGroupViaApi(call);
  const responses = [
    await call("GET", "/health"),
    await call("GET", "/groups"),
    await call("GET", `/groups/${group.id}`),
    await call("GET", "/nope"),
    await call("POST", "/groups", {}),
  ];
  for (const response of responses) {
    assert.equal(response.headers.get("x-powered-by"), null);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.match(response.headers.get("content-type"), /^application\/json/);
  }
});

test("GET /health reports ok while the database is connected", async () => {
  const response = await call("GET", "/health");
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { status: "ok", suggestions: "rules" }); // this server has no model
});

// ---------- robustness: random bodies never cause a 500 ----------

const FIELD_NAMES = [
  "name", "memberNames", "description", "payerId", "totalPaise", "shares", "expectedVersion",
  "memberId", "amountPaise", "fromMemberId", "toMemberId", "__proto__", "constructor", "x",
];

function randomJsonValue(random, depth = 0) {
  const kinds = depth >= 3 ? 8 : 10;
  switch (random.nextInt(0, kinds - 1)) {
    case 0: return null;
    case 1: return random.nextInt(0, 1) === 1;
    case 2: return random.nextInt(-5, 5);
    case 3: return random.nextInt(0, 1) === 1 ? 1e21 : -1e21;
    case 4: return random.nextInt(1, 999) / 7;
    case 5: return ["", " ", "a", "Asha", "x".repeat(random.nextInt(1, 200)), "tab\there", "é✓", "0123456789abcdef01234567"][random.nextInt(0, 7)];
    case 6: return Number.MAX_SAFE_INTEGER + random.nextInt(0, 3);
    case 7: return random.nextInt(0, 100000);
    case 8: return Array.from({ length: random.nextInt(0, 4) }, () => randomJsonValue(random, depth + 1));
    default: {
      const object = {};
      for (let index = 0; index < random.nextInt(0, 4); index++) {
        object[FIELD_NAMES[random.nextInt(0, FIELD_NAMES.length - 1)]] = randomJsonValue(random, depth + 1);
      }
      return object;
    }
  }
}

// A valid body with one field replaced by a random value, or a fully random object.
function fuzzedBody(random, validBody) {
  if (random.nextInt(0, 1) === 0) {
    const body = {};
    for (let index = 0; index < random.nextInt(0, 5); index++) {
      body[FIELD_NAMES[random.nextInt(0, FIELD_NAMES.length - 1)]] = randomJsonValue(random);
    }
    return body;
  }
  const keys = Object.keys(validBody);
  const body = { ...validBody };
  body[keys[random.nextInt(0, keys.length - 1)]] = randomJsonValue(random);
  return body;
}

test("random request bodies on every body-taking route never produce a 500 (deterministic seed)", async () => {
  const { group, ids } = await createGroupViaApi(call);
  const expense = (await call("POST", `/groups/${group.id}/expenses`, {
    description: "Seed", payerId: ids[0], totalPaise: 9000, shares: splitEqually(9000, ids),
  })).body;

  const targets = [
    { method: "POST", path: "/groups", valid: { name: "G", memberNames: ["A", "B"] } },
    { method: "POST", path: `/groups/${group.id}/members`, valid: { name: "New" } },
    { method: "POST", path: `/groups/${group.id}/expenses`, valid: { description: "d", payerId: ids[0], totalPaise: 3000, shares: splitEqually(3000, ids) } },
    { method: "PUT", path: `/expenses/${expense.id}`, valid: { expectedVersion: 1, description: "d", payerId: ids[0], totalPaise: 3000, shares: splitEqually(3000, ids) } },
    { method: "POST", path: `/expenses/${expense.id}/void`, valid: { expectedVersion: 1 } },
    { method: "POST", path: `/groups/${group.id}/settlements`, valid: { fromMemberId: ids[1], toMemberId: ids[0], amountPaise: 100 } },
  ];

  const random = makeRandom(31415);
  const statusCounts = {};
  for (let round = 0; round < 60; round++) {
    for (const target of targets) {
      const body = fuzzedBody(random, target.valid);
      const response = await call(target.method, target.path, body);
      statusCounts[response.status] = (statusCounts[response.status] ?? 0) + 1;

      assert.ok(response.status < 500, `${target.method} ${target.path} with ${JSON.stringify(body)} gave ${response.status}: ${response.text}`);
      if (response.status >= 400) {
        assert.equal(typeof response.body?.error?.code, "string", response.text);
        assert.equal(typeof response.body.error.message, "string", response.text);
      }
    }
  }
  assert.equal({}.polluted, undefined);
  // the generator must reach both outcomes, otherwise it proves little
  assert.ok((statusCounts[400] ?? 0) > 100, JSON.stringify(statusCounts));
  assert.ok(Object.keys(statusCounts).some((status) => status.startsWith("2")), JSON.stringify(statusCounts));
});
