// The Ollama client, against a small fake Ollama server that runs in this process (a real HTTP
// server on a free port, so real requests and real timeouts are tested; no model is involved).

import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

import { AiUnavailableError, createOllamaClient } from "../src/ai/ollamaClient.js";

// Starts a fake server; `handle(request, body, response)` answers. Resolves to { baseUrl, requests, stop }.
async function startFakeOllama(handle) {
  const requests = [];
  const server = http.createServer((request, response) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      requests.push({ method: request.method, url: request.url, headers: request.headers, text });
      handle(request, text, response);
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    requests,
    async stop() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

function answerWith(content) {
  return (request, text, response) => {
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ message: { role: "assistant", content } }));
  };
}

const SCHEMA = { type: "object", properties: { category: { type: "string" } }, required: ["category"] };
const QUESTION = { system: "Label it.", user: "Dinner at Zomato", schema: SCHEMA };

async function assertUnavailable(promise, pattern) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof AiUnavailableError, `${error.name}: ${error.message}`);
    assert.equal(error.name, "AiUnavailableError");
    assert.match(error.message, pattern);
    return true;
  });
}

test("chatJson sends one POST to /api/chat with the model, the two messages, the schema and no streaming", async () => {
  const fake = await startFakeOllama(answerWith('{"category":"Food"}'));
  try {
    const client = createOllamaClient({ baseUrl: fake.baseUrl, model: "qwen2.5:3b" });
    await client.chatJson(QUESTION);

    assert.equal(fake.requests.length, 1);
    const [request] = fake.requests;
    assert.equal(request.method, "POST");
    assert.equal(request.url, "/api/chat");
    assert.match(request.headers["content-type"], /^application\/json/);
    assert.deepEqual(JSON.parse(request.text), {
      model: "qwen2.5:3b",
      stream: false,
      format: SCHEMA,
      options: { temperature: 0, num_predict: 300 },
      messages: [
        { role: "system", content: "Label it." },
        { role: "user", content: "Dinner at Zomato" },
      ],
    });
  } finally {
    await fake.stop();
  }
});

test("chatJson returns the JSON that the model's message contains", async () => {
  const fake = await startFakeOllama(answerWith('{"category":"Food","extra":[1,2]}'));
  try {
    const client = createOllamaClient({ baseUrl: fake.baseUrl, model: "m" });
    assert.deepEqual(await client.chatJson(QUESTION), { category: "Food", extra: [1, 2] });
  } finally {
    await fake.stop();
  }
});

test("chatJson does not judge what the JSON is: any JSON value is passed on for the caller to check", async () => {
  for (const content of ['"just text"', "5", "null", "[1]"]) {
    const fake = await startFakeOllama(answerWith(content));
    try {
      const client = createOllamaClient({ baseUrl: fake.baseUrl, model: "m" });
      assert.deepEqual(await client.chatJson(QUESTION), JSON.parse(content), content);
    } finally {
      await fake.stop();
    }
  }
});

test("slashes at the end of the address do not matter", async () => {
  const fake = await startFakeOllama(answerWith("{}"));
  try {
    const client = createOllamaClient({ baseUrl: `${fake.baseUrl}///`, model: "m" });
    await client.chatJson(QUESTION);
    assert.equal(fake.requests[0].url, "/api/chat");
  } finally {
    await fake.stop();
  }
});

test("an error status from the server is AiUnavailableError, with the status in the message", async () => {
  for (const status of [404, 500, 503]) {
    const fake = await startFakeOllama((request, text, response) => {
      response.statusCode = status;
      response.end(JSON.stringify({ error: "model not found" }));
    });
    try {
      const client = createOllamaClient({ baseUrl: fake.baseUrl, model: "m" });
      await assertUnavailable(client.chatJson(QUESTION), new RegExp(`^the model server answered with status ${status}$`)); // exactly this message, not wrapped again
    } finally {
      await fake.stop();
    }
  }
});

test("an answer that is not what Ollama sends is AiUnavailableError", async () => {
  const bodies = [
    "this is not json at all",
    JSON.stringify({}),
    JSON.stringify({ message: {} }),
    JSON.stringify({ message: { content: 42 } }),
    JSON.stringify({ message: { content: null } }),
    JSON.stringify(null),
  ];
  for (const body of bodies) {
    const fake = await startFakeOllama((request, text, response) => response.end(body));
    try {
      const client = createOllamaClient({ baseUrl: fake.baseUrl, model: "m" });
      await assertUnavailable(client.chatJson(QUESTION), /./);
    } finally {
      await fake.stop();
    }
  }
});

test("a message whose content is not JSON is AiUnavailableError", async () => {
  for (const content of ["Sure! The category is Food.", "", '{"category": ', "```json\n{}\n```"]) {
    const fake = await startFakeOllama(answerWith(content));
    try {
      const client = createOllamaClient({ baseUrl: fake.baseUrl, model: "m" });
      await assertUnavailable(client.chatJson(QUESTION), /could not be used/);
    } finally {
      await fake.stop();
    }
  }
});

test("a server that does not answer in time is AiUnavailableError, and the wait is the timeout, not longer", async () => {
  const fake = await startFakeOllama(() => {
    /* never answers */
  });
  try {
    const client = createOllamaClient({ baseUrl: fake.baseUrl, model: "m", timeoutMs: 150 });
    const started = Date.now();
    await assertUnavailable(client.chatJson(QUESTION), /did not answer within 150 ms/);
    const waited = Date.now() - started;
    assert.ok(waited >= 100 && waited < 3000, `waited ${waited} ms`);
  } finally {
    await fake.stop();
  }
});

test("a server that is not running is AiUnavailableError", async () => {
  const fake = await startFakeOllama(answerWith("{}"));
  const { baseUrl } = fake;
  await fake.stop(); // now nothing listens there
  const client = createOllamaClient({ baseUrl, model: "m" });
  await assertUnavailable(client.chatJson(QUESTION), /could not be used/);
});

test("the timeout timer is cancelled once the answer has arrived", async () => {
  let seenSignal;
  const fetchImpl = async (url, options) => {
    seenSignal = options.signal;
    return { ok: true, status: 200, json: async () => ({ message: { content: "{}" } }) };
  };
  const client = createOllamaClient({ baseUrl: "http://example.invalid", model: "m", timeoutMs: 100, fetchImpl });
  await client.chatJson(QUESTION);
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.equal(seenSignal.aborted, false, "the timer must not fire after a successful answer");
});

test("the timeout timer is cancelled after a failure too", async () => {
  let seenSignal;
  const fetchImpl = async (url, options) => {
    seenSignal = options.signal;
    return { ok: false, status: 500, json: async () => ({}) };
  };
  const client = createOllamaClient({ baseUrl: "http://example.invalid", model: "m", timeoutMs: 100, fetchImpl });
  await assert.rejects(client.chatJson(QUESTION), AiUnavailableError);
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.equal(seenSignal.aborted, false);
});

test("the client reports the model it asks", () => {
  assert.equal(createOllamaClient({ baseUrl: "http://x", model: "llama3.2:3b" }).model, "llama3.2:3b");
});
