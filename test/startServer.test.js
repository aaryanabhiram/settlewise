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
  assert.deepEqual(health, { status: 200, body: { status: "ok" } });

  await server.stop();
  assert.equal(isDatabaseConnected(), false, "the database connection is closed");
  await assert.rejects(fetch(`http://127.0.0.1:${server.port}/health`), "the port no longer answers");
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
  assert.deepEqual(health, { status: 503, body: { status: "unavailable" } });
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
    assert.deepEqual(await getJson(`http://127.0.0.1:${port}/health`), { status: 200, body: { status: "ok" } });

    const created = await getJson(`http://127.0.0.1:${port}/groups`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "From the real process", memberNames: ["Asha"] }),
    });
    assert.equal(created.status, 201);
    const fetched = await getJson(`http://127.0.0.1:${port}/groups/${created.body.id}`);
    assert.equal(fetched.status, 200);
    assert.equal(fetched.body.name, "From the real process");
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
