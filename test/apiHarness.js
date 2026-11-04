// Test helper (not a test file): starts a real MongoDB server and the real HTTP
// server (on any free port) for one test file, and sends requests to it with
// Node's built-in fetch. Each test file runs in its own process.

import { MongoMemoryServer } from "mongodb-memory-server";

import { startServer } from "../src/startServer.js";
import { Group } from "../src/db/groupModel.js";
import { Expense } from "../src/db/expenseModel.js";
import { Settlement } from "../src/db/settlementModel.js";

export async function startApiTest() {
  const database = await MongoMemoryServer.create();
  const server = await startServer({ databaseUri: database.getUri(), port: 0 });
  const baseUrl = `http://127.0.0.1:${server.port}`;
  await Promise.all([Group.init(), Expense.init(), Settlement.init()]);

  // call("POST", "/groups", { ... }) -> { status, headers, body, text }
  //   body is the parsed JSON (null if the response was not JSON); text is the raw response.
  //   options.rawBody sends exactly this text; options.headers overrides headers.
  async function call(method, path, body, options = {}) {
    const headers = { ...options.headers };
    let sent;
    if (options.rawBody !== undefined) {
      sent = options.rawBody;
      headers["Content-Type"] ??= "application/json";
    } else if (body !== undefined) {
      sent = JSON.stringify(body);
      headers["Content-Type"] ??= "application/json";
    }
    const response = await fetch(baseUrl + path, { method, headers, body: sent });
    const text = await response.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      // not JSON: leave parsed as null
    }
    return { status: response.status, headers: response.headers, body: parsed, text };
  }

  return { call, baseUrl, database, server };
}

// Creates a group over HTTP and returns it together with its member ids, in order.
export async function createGroupViaApi(call, name = "Trip", memberNames = ["Asha", "Bela", "Chirag"]) {
  const response = await call("POST", "/groups", { name, memberNames });
  if (response.status !== 201) {
    throw new Error(`could not create the group: ${response.status} ${response.text}`);
  }
  return { group: response.body, ids: response.body.members.map((member) => member.id) };
}

export async function stopApiTest(running) {
  await running.server.stop();
  await running.database.stop();
}

export async function emptyAllCollections() {
  await Promise.all([Group.deleteMany({}), Expense.deleteMany({}), Settlement.deleteMany({})]);
}
