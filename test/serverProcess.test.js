// The real program (src/server.js, what `npm start` runs) as a separate process: it reads its
// settings from the environment, connects to a real MongoDB, serves the built client and talks
// to a fake hosted model (an OpenAI-style service that runs in this process). The smoke test is
// then run against it, as it is against a deployed address.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { MongoMemoryServer } from "mongodb-memory-server";

import { runSmokeTest } from "../scripts/smokeTest.js";

const SERVER_FILE = fileURLToPath(new URL("../src/server.js", import.meta.url));
const KEY = "secret-key-value-0123";

let database;
let distFolder;
let fakeModel; // { baseUrl, requests, failing, stop }

// A fake OpenAI-style service. `failing` makes it answer 500; `hanging` makes it never answer.
async function startFakeModel() {
  const state = { requests: [], failing: false, hanging: false };
  const server = http.createServer((request, response) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      state.requests.push({ url: request.url, authorization: request.headers.authorization, body });
      if (state.hanging) {
        return;
      }
      if (state.failing) {
        response.statusCode = 500;
        response.end("{}");
        return;
      }
      const question = body.messages?.[0]?.content ?? "";
      const answer = question.startsWith("You label one expense")
        ? { category: "Food" }
        : { description: "Lunch", amount: "450", payer: "me", participants: ["me", "Guest"], category: "Food" };
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: JSON.stringify(answer) } }] }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  state.baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
  state.stop = async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  };
  return state;
}

async function freePort() {
  const probe = net.createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

// Starts src/server.js with these settings and resolves once it prints that it is listening
// (or has exited). Returns { port, output(), exited, stop() }.
async function startProgram(settings) {
  const port = await freePort();
  const child = spawn(process.execPath, [SERVER_FILE], {
    env: { ...process.env, MONGODB_URI: database.getUri(), PORT: String(port), ...settings },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let text = "";
  child.stdout.on("data", (chunk) => (text += chunk));
  child.stderr.on("data", (chunk) => (text += chunk));
  const exited = new Promise((resolve) => child.on("exit", (code) => resolve(code)));

  const started = Date.now();
  while (!text.includes("web client:") && child.exitCode === null && Date.now() - started < 60000) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return {
    port,
    baseUrl: `http://127.0.0.1:${port}`,
    output: () => text,
    exited,
    async stop() {
      if (child.exitCode === null) {
        child.kill();
        await exited;
      }
    },
  };
}

before(async () => {
  database = await MongoMemoryServer.create();
  distFolder = mkdtempSync(path.join(os.tmpdir(), "built-client-"));
  writeFileSync(path.join(distFolder, "index.html"), '<!doctype html><div id="root"></div>');
  fakeModel = await startFakeModel();
}, { timeout: 600000 });

after(async () => {
  try {
    if (fakeModel) await fakeModel.stop();
  } finally {
    try {
      if (database) await database.stop();
    } finally {
      rmSync(distFolder, { recursive: true, force: true });
    }
  }
});

function hostedSettings(extra = {}) {
  return { AI_BASE_URL: fakeModel.baseUrl, AI_API_KEY: KEY, AI_MODEL: "small-model", CLIENT_DIST: distFolder, ...extra };
}

test("the program starts from its settings, uses the hosted model and passes the smoke test with the model required", async () => {
  fakeModel.failing = false;
  fakeModel.requests.length = 0;
  const program = await startProgram(hostedSettings());
  try {
    assert.match(program.output(), /listening on http:\/\/127\.0\.0\.1:\d+/);
    assert.match(program.output(), /suggestions: hosted model small-model at 127\.0\.0\.1:\d+/);
    assert.match(program.output(), /web client: served from /);

    const result = await runSmokeTest({ baseUrl: program.baseUrl, requireModel: true });
    assert.equal(result.passed, true, JSON.stringify(result.steps.find((step) => !step.ok)));
    assert.equal(result.suggestionsConfigured, "model");

    assert.ok(fakeModel.requests.length >= 2, "the model was asked");
    for (const request of fakeModel.requests) {
      assert.equal(request.url, "/v1/chat/completions");
      assert.equal(request.authorization, `Bearer ${KEY}`);
      assert.equal(request.body.model, "small-model");
      assert.deepEqual(request.body.response_format, { type: "json_object" });
    }
    assert.ok(!program.output().includes(KEY), "the key is not in the output");
    assert.match(program.output(), /POST \/auth\/register 201 \d+ms/, "requests are logged");
    assert.ok(!/\/health /.test(program.output()), "successful health checks are not logged");
  } finally {
    await program.stop();
  }
});

test("when the model service fails, the application still works, the log says why and never contains the key", async () => {
  fakeModel.failing = true;
  const program = await startProgram(hostedSettings());
  try {
    const lenient = await runSmokeTest({ baseUrl: program.baseUrl });
    assert.equal(lenient.passed, true, JSON.stringify(lenient.steps.find((step) => !step.ok)));
    assert.match(program.output(), /model unavailable, using plain rules: the model service answered with status 500/);
    assert.ok(!program.output().includes(KEY));

    const strict = await runSmokeTest({ baseUrl: program.baseUrl, requireModel: true });
    assert.equal(strict.passed, false, "requiring the model notices that it is not being used");
  } finally {
    fakeModel.failing = false;
    await program.stop();
  }
});

test("LOG_ADDRESSES adds the caller's address, as chosen by TRUST_PROXY, to the request log", async () => {
  const program = await startProgram({ CLIENT_DIST: distFolder, LOG_ADDRESSES: "true", TRUST_PROXY: "1" });
  try {
    await fetch(`${program.baseUrl}/`, { headers: { "X-Forwarded-For": "6.6.6.6, 198.51.100.7" } });
    await fetch(`${program.baseUrl}/`);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const lines = program.output().split("\n").filter((line) => line.startsWith("GET / "));
    assert.match(lines[0], / from 198\.51\.100\.7$/);
    assert.match(lines[1], / from 127\.0\.0\.1$/, "no forwarding header: the connection's own address");
  } finally {
    await program.stop();
  }
  const quiet = await startProgram({ CLIENT_DIST: distFolder });
  try {
    await fetch(`${quiet.baseUrl}/`);
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.ok(!/ms from /.test(quiet.output()), "off unless asked for");
  } finally {
    await quiet.stop();
  }
});

test("AI_MAX_TOKENS and AI_REASONING_EFFORT reach the hosted client", async () => {
  fakeModel.requests.length = 0;
  const program = await startProgram(hostedSettings({ AI_MAX_TOKENS: "2000", AI_REASONING_EFFORT: "low" }));
  try {
    const result = await runSmokeTest({ baseUrl: program.baseUrl, requireModel: true });
    assert.equal(result.passed, true, JSON.stringify(result.steps.find((step) => !step.ok)));
    assert.ok(fakeModel.requests.length >= 2);
    for (const request of fakeModel.requests) {
      assert.equal(request.body.max_tokens, 2000);
      assert.equal(request.body.reasoning_effort, "low");
    }
  } finally {
    await program.stop();
  }
});

test("AI_JSON_MODE and AI_TIMEOUT_MS reach the hosted client", async () => {
  fakeModel.requests.length = 0;
  const schemaMode = await startProgram(hostedSettings({ AI_JSON_MODE: "json_schema" }));
  try {
    const result = await runSmokeTest({ baseUrl: schemaMode.baseUrl, requireModel: true });
    assert.equal(result.passed, true, JSON.stringify(result.steps.find((step) => !step.ok)));
    assert.ok(fakeModel.requests.length >= 2);
    for (const request of fakeModel.requests) {
      assert.equal(request.body.response_format.type, "json_schema");
    }
  } finally {
    await schemaMode.stop();
  }

  fakeModel.hanging = true;
  const impatient = await startProgram(hostedSettings({ AI_TIMEOUT_MS: "1000" }));
  try {
    const started = Date.now();
    const result = await runSmokeTest({ baseUrl: impatient.baseUrl });
    assert.equal(result.passed, true, "the application works while the model does not answer");
    assert.match(impatient.output(), /did not answer within 1000 ms/);
    assert.ok(Date.now() - started < 15000, "the one-second setting was used, not the 20-second default");
  } finally {
    fakeModel.hanging = false;
    await impatient.stop();
  }
});

test("without any model settings the program says so and serves plain-rule suggestions", async () => {
  const program = await startProgram({ CLIENT_DIST: distFolder });
  try {
    assert.match(program.output(), /suggestions: plain rules \(no model configured\)/);
    const response = await fetch(`${program.baseUrl}/health`);
    assert.deepEqual(await response.json(), { status: "ok", suggestions: "rules" });
  } finally {
    await program.stop();
  }
});

test("a wrong setting stops the program with a message that names the setting and not its value", async () => {
  const cases = [
    [hostedSettings({ AI_API_KEY: "" }), /AI_API_KEY must be set/],
    [hostedSettings({ AI_BASE_URL: "http://api.example.com/v1" }), /AI_BASE_URL must be an https address/],
    [hostedSettings({ TRUST_PROXY: "9" }), /TRUST_PROXY must be a whole number from 0 to 5/],
    [hostedSettings({ OLLAMA_URL: "http://127.0.0.1:11434" }), /cannot both be set/],
  ];
  for (const [settings, pattern] of cases) {
    const program = await startProgram(settings);
    try {
      assert.equal(await program.exited, 1);
      assert.match(program.output(), pattern);
      assert.ok(!program.output().includes(KEY), "the key is not in the message");
    } finally {
      await program.stop();
    }
  }
});

test("a client folder with no build stops the program at start-up", async () => {
  const empty = mkdtempSync(path.join(os.tmpdir(), "no-client-"));
  const program = await startProgram(hostedSettings({ CLIENT_DIST: empty }));
  try {
    assert.equal(await program.exited, 1);
    assert.match(program.output(), /build the client first/);
  } finally {
    await program.stop();
    rmSync(empty, { recursive: true, force: true });
  }
});

test("a database that cannot be reached stops the program with an error, not a hang", async () => {
  const port = await freePort();
  const child = spawn(process.execPath, [SERVER_FILE], {
    env: { ...process.env, MONGODB_URI: `mongodb://127.0.0.1:${await freePort()}/x`, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let text = "";
  child.stderr.on("data", (chunk) => (text += chunk));
  const waitStarted = Date.now();
  try {
    const code = await new Promise((resolve) => child.on("exit", resolve));
    assert.equal(code, 1);
    assert.ok(text.length > 0, "a message was printed");
    assert.ok(Date.now() - waitStarted < 20000, "the database is given up on after about ten seconds, not the driver's thirty");
  } finally {
    if (child.exitCode === null) child.kill();
  }
}, { timeout: 40000 });
