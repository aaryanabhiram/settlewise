// Test helper (not a test file): starts a real MongoDB server and the real HTTP
// server (on any free port) for one test file, and sends requests to it with
// Node's built-in fetch. Each test file runs in its own process.
//
// Every request is made by a logged-in user unless a test says otherwise: the helper registers
// a default user, "Asha", and keeps her session cookie in a cookie jar, as a browser would.
// `registerClient` makes further people (each with their own cookie jar), and `anonymousCall`
// makes requests with no login at all.

import { MongoMemoryServer } from "mongodb-memory-server";

import { createApp } from "../src/api/app.js";
import { startServer } from "../src/startServer.js";
import { Group } from "../src/db/groupModel.js";
import { Expense } from "../src/db/expenseModel.js";
import { Settlement } from "../src/db/settlementModel.js";
import { User } from "../src/db/userModel.js";
import { Session } from "../src/db/sessionModel.js";
import { createCookieJar } from "./cookieJar.js";

export const TEST_PASSWORD = "correct horse battery";
const TEST_PASSWORD_COST = 10; // password hashing at the cost of a quick test, not of real use

// `options.secureCookies` starts the server with the Secure login cookie switched on;
// `options.aiClient` gives it a (fake) language model for the suggestions; `options.trustProxy` and
// `options.clientDist` are passed on as they are (the number of proxies in front, the built client).
export async function startApiTest(options = {}) {
  const database = await MongoMemoryServer.create();
  const server = await startServer({
    databaseUri: database.getUri(),
    port: 0,
    passwordCost: TEST_PASSWORD_COST,
    secureCookies: options.secureCookies ?? false,
    aiClient: options.aiClient ?? null,
    trustProxy: options.trustProxy ?? 0,
    clientDist: options.clientDist ?? null,
  });
  const baseUrl = `http://127.0.0.1:${server.port}`;
  await Promise.all([Group.init(), Expense.init(), Settlement.init(), User.init(), Session.init()]);

  // A function that sends requests with its own cookie jar:
  // call("POST", "/groups", { ... }) -> { status, headers, body, text }
  //   body is the parsed JSON (null if the response was not JSON); text is the raw response.
  //   options.rawBody sends exactly this text; options.headers overrides headers.
  function makeCaller() {
    const jar = createCookieJar();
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
      const response = await jar.fetch(baseUrl + path, { method, headers, body: sent });
      const text = await response.text();
      let parsed = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        // not JSON: leave parsed as null
      }
      return { status: response.status, headers: response.headers, body: parsed, text };
    }
    return { call, jar };
  }

  let registered = 0;
  // Registers a new account and returns { call, user, email, jar }: `call` is logged in as that user.
  async function registerClient(displayName) {
    registered += 1;
    const email = `${displayName.toLowerCase().replace(/[^a-z0-9]/g, "")}${registered}@example.com`;
    const caller = makeCaller();
    const response = await caller.call("POST", "/auth/register", { email, displayName, password: TEST_PASSWORD });
    if (response.status !== 201) {
      throw new Error(`could not register ${displayName}: ${response.status} ${response.text}`);
    }
    return { call: caller.call, jar: caller.jar, user: response.body.user, email };
  }

  const defaultClient = await registerClient("Asha");
  const anonymous = makeCaller();

  return {
    call: defaultClient.call, // the default user's requests
    user: defaultClient.user,
    jar: defaultClient.jar, // the default user's cookie jar (for code that does its own fetching)
    anonymousCall: anonymous.call, // requests with no login
    makeCaller,
    registerClient,
    baseUrl,
    database,
    server,
  };
}

// A second application, on its own port, that uses the database of the one started by
// startApiTest (the process has a single database connection, so a test file cannot start two
// of those). For tests that need servers set up differently. Returns { baseUrl, anonymousCall, stop }.
export async function startExtraApp(options = {}) {
  const app = createApp({
    passwordCost: TEST_PASSWORD_COST,
    secureCookies: options.secureCookies ?? false,
    aiClient: options.aiClient ?? null,
    trustProxy: options.trustProxy ?? 0,
    clientDist: options.clientDist ?? null,
  });
  const httpServer = await new Promise((resolve, reject) => {
    const listening = app.listen(0, "127.0.0.1", (error) => (error ? reject(error) : resolve(listening)));
  });
  const baseUrl = `http://127.0.0.1:${httpServer.address().port}`;

  async function anonymousCall(method, path, body, callOptions = {}) {
    const headers = { ...callOptions.headers };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    const response = await fetch(baseUrl + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      // not JSON
    }
    return { status: response.status, headers: response.headers, body: parsed, text };
  }

  async function stop() {
    await new Promise((resolve) => {
      httpServer.closeAllConnections();
      httpServer.close(resolve);
    });
  }
  return { baseUrl, anonymousCall, stop };
}

// Creates a group over HTTP as the caller and returns it together with the ids of its members.
// The caller becomes the first member (linked to their account); `otherNames` are the others.
// `ids` lists every member's id in order, the caller's first.
export async function createGroupViaApi(call, name = "Trip", otherNames = ["Bela", "Chirag"]) {
  const response = await call("POST", "/groups", { name, memberNames: otherNames });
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
  await Promise.all([
    Group.deleteMany({}),
    Expense.deleteMany({}),
    Settlement.deleteMany({}),
    // users and sessions stay: the default user must remain logged in between tests
  ]);
}
