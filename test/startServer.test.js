// Starting and stopping the server, and the real entry point (src/server.js)
// run as a separate process.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { MongoMemoryServer } from "mongodb-memory-server";

import { startServer } from "../src/startServer.js";
import { isDatabaseConnected, disconnectFromDatabase } from "../src/db/connection.js";
import { createCookieJar } from "./cookieJar.js";
import { User } from "../src/db/userModel.js";
import { Session } from "../src/db/sessionModel.js";

const SERVER_FILE = fileURLToPath(new URL("../src/server.js", import.meta.url));

let database;

before(async () => {
  database = await MongoMemoryServer.create();
}, { timeout: 600000 });

after(async () => {
  await database.stop();
});

async function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

async function getJson(url, options) {
  const response = await fetch(url, options);
  return { status: response.status, body: await response.json() };
}

test("startServer listens on a free port, answers requests and stops cleanly", async () => {
  const server = await startServer({ databaseUri: database.getUri(), port: 0 });
  assert.ok(Number.isInteger(server.port) && server.port > 0);
  assert.equal(isDatabaseConnected(), true);

  const health = await getJson(`http://127.0.0.1:${server.port}/health`);
  assert.deepEqual(health, { status: 200, body: { status: "ok", suggestions: "rules" } });

  await server.stop();
  assert.equal(isDatabaseConnected(), false, "the database connection is closed");
  await assert.rejects(fetch(`http://127.0.0.1:${server.port}/health`), "the port no longer answers");
});

test("startServer waits for the indexes before it listens, and they exist when it has finished", async () => {
  const fresh = await MongoMemoryServer.create(); // a database where nothing has built any index yet
  // Mongoose also builds indexes by itself in the background, which could hide a missing wait; so the
  // build of the user index is made slow here, and the test checks that startServer waited for it.
  const realInit = User.init.bind(User);
  let indexBuildFinished = false;
  User.init = async () => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    await realInit();
    indexBuildFinished = true;
  };
  let server;
  try {
    server = await startServer({ databaseUri: fresh.getUri(), port: 0, passwordCost: 10 });
    assert.equal(indexBuildFinished, true, "startServer returned before the user index was built");
    const userIndexes = await User.collection.indexes();
    const emailIndex = userIndexes.find((index) => index.key.email === 1);
    assert.ok(emailIndex && emailIndex.unique === true, "the unique index on the email address exists");
    const sessionIndexes = await Session.collection.indexes();
    assert.ok(sessionIndexes.some((index) => index.key.tokenHash === 1 && index.unique === true), "the unique index on the token hash exists");
    assert.ok(sessionIndexes.some((index) => index.key.expiresAt === 1 && index.expireAfterSeconds === 0), "the expiry index exists");
  } finally {
    User.init = realInit;
    if (server) await server.stop();
    await fresh.stop();
  }
});

test("stop() also works when a keep-alive connection is still open", async () => {
  const server = await startServer({ databaseUri: database.getUri(), port: 0 });
  const response = await fetch(`http://127.0.0.1:${server.port}/health`, { headers: { Connection: "keep-alive" } });
  await response.text();
  await Promise.race([
    server.stop(),
    new Promise((_, reject) => setTimeout(() => reject(new Error("stop() did not finish in 10 s")), 10000)),
  ]);
});

test("stop() waits for a request that is in progress, and that request still gets its answer", async () => {
  const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
  const server = await startServer({ databaseUri: database.getUri(), port: 0 });
  const socket = net.connect(server.port, "127.0.0.1");
  let received = "";
  let stopped = false;
  let stopping = null;
  try {
    await new Promise((resolve) => socket.once("connect", resolve));
    socket.on("data", (chunk) => (received += chunk));
    socket.write("GET /health HTTP/1.1\r\nHost: test\r\n"); // the headers are not finished: a request is in progress
    await sleep(150);

    stopping = server.stop().then(() => {
      stopped = true;
    });
    await sleep(400);
    assert.equal(stopped, false, "stop() must not finish while a request is still being served");

    socket.write("\r\n"); // the request is now complete
    await stopping;
    assert.match(received, /^HTTP\/1\.1 200 OK/);
    assert.equal(isDatabaseConnected(), false);
  } finally {
    socket.destroy();
    if (stopping === null) {
      await server.stop(); // the test failed before stop() was called: do not leave the server running
    } else {
      await stopping;
    }
  }
});

test("/health says 503 unavailable once the database connection is gone", async () => {
  const server = await startServer({ databaseUri: database.getUri(), port: 0 });
  await disconnectFromDatabase();
  const health = await getJson(`http://127.0.0.1:${server.port}/health`);
  assert.deepEqual(health, { status: 503, body: { status: "unavailable", suggestions: "rules" } });
  await server.stop();
});

test("startServer listens on 127.0.0.1 unless told otherwise", async () => {
  const server = await startServer({ databaseUri: database.getUri(), port: 0 });
  try {
    assert.equal(server.host, "127.0.0.1");
    assert.equal((await getJson(`http://127.0.0.1:${server.port}/health`)).status, 200);
  } finally {
    await server.stop();
  }
});

test("startServer fails, and leaves nothing open, when the port is already taken", async () => {
  // The blocker listens on the same address the server will try to use.
  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(0, "127.0.0.1", resolve));
  const takenPort = blocker.address().port;
  let started;
  try {
    await assert.rejects(
      async () => {
        started = await startServer({ databaseUri: database.getUri(), port: takenPort, host: "127.0.0.1" });
      },
      /EADDRINUSE/
    );
    assert.equal(isDatabaseConnected(), false, "the connection opened for the attempt was closed again");
  } finally {
    // If the server did start by mistake, stop it, so a failing test cannot leave the process hanging.
    if (started) await started.stop();
    await new Promise((resolve) => blocker.close(resolve));
  }
});

test("startServer fails on an empty database uri", async () => {
  await assert.rejects(startServer({ databaseUri: "", port: 0 }), /database uri must be a non-empty string/);
});

// ---------- the real entry point, as its own process ----------

function runServerProcess(env) {
  const child = spawn(process.execPath, [SERVER_FILE], { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => (stdout += chunk));
  child.stderr.on("data", (chunk) => (stderr += chunk));
  const exited = new Promise((resolve) => child.once("exit", (code) => resolve(code)));
  return { child, exited, output: () => ({ stdout, stderr }) };
}

async function waitForOutput(run, pattern, milliseconds = 30000) {
  const deadline = Date.now() + milliseconds;
  while (Date.now() < deadline) {
    if (pattern.test(run.output().stdout)) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`no output matching ${pattern} within ${milliseconds} ms; got: ${JSON.stringify(run.output())}`);
}

test("npm start's entry point (src/server.js) serves requests using MONGODB_URI and PORT", async () => {
  const port = await freePort();
  const run = runServerProcess({ MONGODB_URI: database.getUri(), PORT: String(port) });
  try {
    await waitForOutput(run, new RegExp(`listening on http://127\\.0\\.0\\.1:${port}`));
    assert.deepEqual(await getJson(`http://127.0.0.1:${port}/health`), { status: 200, body: { status: "ok", suggestions: "rules" } });

    // the real process needs a login like any other client: register (which logs in), then use the cookie
    const jar = createCookieJar();
    const registered = await jar.fetch(`http://127.0.0.1:${port}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "process@example.com", displayName: "Asha", password: "correct horse battery" }),
    });
    assert.equal(registered.status, 201);
    const created = await jar.fetch(`http://127.0.0.1:${port}/groups`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "From the real process", memberNames: ["Bela"] }),
    });
    assert.equal(created.status, 201);
    const group = await created.json();
    const fetched = await jar.fetch(`http://127.0.0.1:${port}/groups/${group.id}`);
    assert.equal(fetched.status, 200);
    assert.equal((await fetched.json()).name, "From the real process");
  } finally {
    run.child.kill();
    await run.exited;
  }
});

test("the entry point exits with code 1 and a clear message when MONGODB_URI is missing", async () => {
  const run = runServerProcess({ MONGODB_URI: "", PORT: "3999" });
  assert.equal(await run.exited, 1);
  assert.match(run.output().stderr, /MONGODB_URI must be set/);
});

test("the entry point exits with code 1 when PORT is invalid", async () => {
  const run = runServerProcess({ MONGODB_URI: database.getUri(), PORT: "70000" });
  assert.equal(await run.exited, 1);
  assert.match(run.output().stderr, /PORT must be a whole number from 1 to 65535/);
});

test("logRequests writes one line per request to the console, and nothing when it is off", async () => {
  const lines = [];
  const original = console.log;
  console.log = (line) => lines.push(line);
  let quiet;
  let loud;
  try {
    quiet = await startServer({ databaseUri: database.getUri(), port: 0 });
    await fetch(`http://127.0.0.1:${quiet.port}/no/such/route?secret=1`);
    await quiet.stop();
    assert.deepEqual(lines, [], "logging is off unless asked for");

    loud = await startServer({ databaseUri: database.getUri(), port: 0, logRequests: true });
    await fetch(`http://127.0.0.1:${loud.port}/no/such/route?secret=1`);
    await loud.stop();

    loud = await startServer({ databaseUri: database.getUri(), port: 0, logRequests: true, logAddresses: true, trustProxy: 1 });
    await fetch(`http://127.0.0.1:${loud.port}/no/such/route`, { headers: { "X-Forwarded-For": "6.6.6.6, 198.51.100.7" } });
    await loud.stop();
    loud = null;
  } finally {
    console.log = original;
    if (loud) await loud.stop();
  }
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^GET \/no\/such\/route 401 \d+ms$/);
  assert.match(lines[1], /^GET \/no\/such\/route 401 \d+ms from 198\.51\.100\.7$/, "the address the proxy count selects");
});
