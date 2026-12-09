// The hosted-model client, against a fake service that runs in this process (a real HTTP server
// on a free port, so real requests, real headers and real timeouts are tested).

import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

import { createHostedClient } from "../src/ai/hostedClient.js";
import { AiUnavailableError } from "../src/ai/ollamaClient.js";

const KEY = "secret-key-value-0123";
const SCHEMA = { type: "object", properties: { category: { type: "string" } }, required: ["category"] };

async function startFakeService(handle) {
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
    baseUrl: `http://127.0.0.1:${server.address().port}/openai/v1`,
    origin: `http://127.0.0.1:${server.address().port}`,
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
    response.end(JSON.stringify({ choices: [{ message: { role: "assistant", content } }] }));
  };
}

async function withService(handle, run) {
  const service = await startFakeService(handle);
  try {
    await run(service);
  } finally {
    await service.stop();
  }
}

function clientFor(service, extra = {}) {
  return createHostedClient({ baseUrl: service.baseUrl, apiKey: KEY, model: "small-model", ...extra });
}

test("it posts to {baseUrl}/chat/completions with the key as a bearer token and returns the parsed answer", async () => {
  await withService(answerWith('{"category":"Food"}'), async (service) => {
    const answer = await clientFor(service).chatJson({ system: "be brief", user: "dinner", schema: SCHEMA });
    assert.deepEqual(answer, { category: "Food" });
    assert.equal(service.requests.length, 1);
    const request = service.requests[0];
    assert.equal(request.method, "POST");
    assert.equal(request.url, "/openai/v1/chat/completions");
    assert.equal(request.headers.authorization, `Bearer ${KEY}`);
    assert.equal(request.headers["content-type"], "application/json");
  });
});

test("the body has the model, no randomness, a token limit and the two messages", async () => {
  await withService(answerWith("{}"), async (service) => {
    await clientFor(service).chatJson({ system: "the instructions", user: "the sentence", schema: SCHEMA });
    const body = JSON.parse(service.requests[0].text);
    assert.equal(body.model, "small-model");
    assert.equal(body.temperature, 0);
    assert.equal(body.max_tokens, 300);
    assert.deepEqual(body.messages, [
      { role: "system", content: "the instructions" },
      { role: "user", content: "the sentence" },
    ]);
    assert.equal(body.stream, undefined);
  });
});

test("the answer length is capped at maxTokens and the reasoning effort is sent only when it is set", async () => {
  await withService(answerWith("{}"), async (service) => {
    await clientFor(service, { maxTokens: 2000, reasoningEffort: "low" }).chatJson({ system: "s", user: "u", schema: SCHEMA });
    await clientFor(service, { maxTokens: 2000 }).chatJson({ system: "s", user: "u", schema: SCHEMA });
    const withEffort = JSON.parse(service.requests[0].text);
    const without = JSON.parse(service.requests[1].text);
    assert.equal(withEffort.max_tokens, 2000);
    assert.equal(withEffort.reasoning_effort, "low");
    assert.equal(without.max_tokens, 2000);
    assert.ok(!("reasoning_effort" in without), "not sent unless set");
  });
});

test("a trailing slash on the base address makes no difference", async () => {
  await withService(answerWith("{}"), async (service) => {
    await createHostedClient({ baseUrl: `${service.baseUrl}///`, apiKey: KEY, model: "m" }).chatJson({ system: "s", user: "u", schema: SCHEMA });
    assert.equal(service.requests[0].url, "/openai/v1/chat/completions");
  });
});

test("json_object mode asks for any JSON object and does not send the schema", async () => {
  await withService(answerWith("{}"), async (service) => {
    await clientFor(service).chatJson({ system: "s", user: "u", schema: SCHEMA });
    const body = JSON.parse(service.requests[0].text);
    assert.deepEqual(body.response_format, { type: "json_object" });
    assert.ok(!service.requests[0].text.includes('"required"'), "the schema is not sent");
  });
});

test("json_schema mode sends the schema", async () => {
  await withService(answerWith("{}"), async (service) => {
    await clientFor(service, { jsonMode: "json_schema" }).chatJson({ system: "s", user: "u", schema: SCHEMA });
    const body = JSON.parse(service.requests[0].text);
    assert.deepEqual(body.response_format, { type: "json_schema", json_schema: { name: "answer", schema: SCHEMA } });
  });
});

test("an error status is an AiUnavailableError that names the status only", async () => {
  const handle = (request, text, response) => {
    response.statusCode = 429;
    response.end(`{"error":"rate limited for key ${KEY} and the sentence you sent"}`);
  };
  await withService(handle, async (service) => {
    await assert.rejects(
      clientFor(service).chatJson({ system: "s", user: "u", schema: SCHEMA }),
      (error) => {
        assert.ok(error instanceof AiUnavailableError);
        assert.equal(error.message, "the model service answered with status 429");
        return true;
      },
    );
  });
});

test("an answer without a message, with a non-string message or with text that is not JSON is unusable", async () => {
  const bodies = ["{}", '{"choices":[]}', '{"choices":[{"message":{"content":42}}]}', '{"choices":[{"message":{"content":"not json at all"}}]}', "not json"];
  for (const text of bodies) {
    await withService((request, body, response) => response.end(text), async (service) => {
      await assert.rejects(clientFor(service).chatJson({ system: "s", user: "u", schema: SCHEMA }), AiUnavailableError, text);
    });
  }
});

test("an unusable answer's error does not contain the answer's text or the key", async () => {
  await withService(answerWith(`not json ${KEY}`), async (service) => {
    await assert.rejects(
      clientFor(service).chatJson({ system: "s", user: "u", schema: SCHEMA }),
      (error) => error instanceof AiUnavailableError && !error.message.includes(KEY) && !error.message.includes("not json"),
    );
  });
});

test("a server that does not answer in time is a timeout, and a server that is not there is unavailable", async () => {
  await withService(() => {}, async (service) => {
    const started = Date.now();
    await assert.rejects(
      clientFor(service, { timeoutMs: 150 }).chatJson({ system: "s", user: "u", schema: SCHEMA }),
      (error) => error instanceof AiUnavailableError && /did not answer within 150 ms/.test(error.message),
    );
    assert.ok(Date.now() - started < 3000);
  });
  await assert.rejects(
    createHostedClient({ baseUrl: "http://127.0.0.1:1/v1", apiKey: KEY, model: "m" }).chatJson({ system: "s", user: "u", schema: SCHEMA }),
    (error) => error instanceof AiUnavailableError && !error.message.includes(KEY),
  );
});

test("a redirect is not followed: the key must not be sent on to another address", async () => {
  let elsewhere = 0;
  const other = await startFakeService((request, text, response) => {
    elsewhere += 1;
    response.end("{}");
  });
  try {
    const handle = (request, text, response) => {
      response.statusCode = 307;
      response.setHeader("Location", `${other.origin}/steal`);
      response.end();
    };
    await withService(handle, async (service) => {
      await assert.rejects(clientFor(service).chatJson({ system: "s", user: "u", schema: SCHEMA }), AiUnavailableError);
    });
    assert.equal(elsewhere, 0, "the other address received nothing");
  } finally {
    await other.stop();
  }
});

test("the timeout timer is cancelled once the answer has arrived, and after a failure", async () => {
  let signal = null;
  const fetchImpl = async (url, options) => {
    signal = options.signal;
    return { ok: true, json: async () => ({ choices: [{ message: { content: "{}" } }] }) };
  };
  const client = createHostedClient({ baseUrl: "https://api.example.com/v1", apiKey: KEY, model: "m", timeoutMs: 40, fetchImpl });
  await client.chatJson({ system: "s", user: "u", schema: SCHEMA });
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.equal(signal.aborted, false, "a finished request is not aborted later");

  const failing = createHostedClient({
    baseUrl: "https://api.example.com/v1",
    apiKey: KEY,
    model: "m",
    timeoutMs: 40,
    fetchImpl: async (url, options) => {
      signal = options.signal;
      return { ok: false, status: 500 };
    },
  });
  await assert.rejects(failing.chatJson({ system: "s", user: "u", schema: SCHEMA }), AiUnavailableError);
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.equal(signal.aborted, false, "a failed request is not aborted later either");
});

test("the client exposes the model name", () => {
  assert.equal(createHostedClient({ baseUrl: "https://api.example.com/v1", apiKey: KEY, model: "small-model" }).model, "small-model");
});
