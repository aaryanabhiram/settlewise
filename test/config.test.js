import { test } from "node:test";
import assert from "node:assert/strict";

import { readConfig } from "../src/config.js";

const URI = "mongodb://127.0.0.1:27017/expenses";

// what the settings of the language model are when none of them is given
const NO_MODEL_DEFAULTS = {
  ollamaUrl: null,
  ollamaModel: "qwen2.5:3b",
  ollamaTimeoutMs: 20000,
  aiBaseUrl: null,
  aiApiKey: null,
  aiModel: null,
  aiJsonMode: "json_object",
  aiTimeoutMs: 20000,
  aiMaxTokens: 300,
  aiReasoningEffort: null,
  trustProxy: 0,
  logAddresses: false,
  clientDist: null,
};

test("readConfig returns the uri, the default port 3000 and the local-only host", () => {
  assert.deepEqual(readConfig({ MONGODB_URI: URI }), { ...NO_MODEL_DEFAULTS, databaseUri: URI, port: 3000, host: "127.0.0.1", secureCookies: false });
});

test("HOST is optional: used when given (trimmed), the local-only default otherwise", () => {
  assert.equal(readConfig({ MONGODB_URI: URI, HOST: "0.0.0.0" }).host, "0.0.0.0");
  assert.equal(readConfig({ MONGODB_URI: URI, HOST: "  localhost " }).host, "localhost");
  assert.equal(readConfig({ MONGODB_URI: URI, HOST: "" }).host, "127.0.0.1");
  assert.equal(readConfig({ MONGODB_URI: URI, HOST: "   " }).host, "127.0.0.1");
});

test("readConfig uses PORT when it is given, and trims the uri", () => {
  assert.deepEqual(readConfig({ MONGODB_URI: `  ${URI}  `, PORT: "8080" }), { ...NO_MODEL_DEFAULTS, databaseUri: URI, port: 8080, host: "127.0.0.1", secureCookies: false });
  assert.equal(readConfig({ MONGODB_URI: URI, PORT: "1" }).port, 1);
  assert.equal(readConfig({ MONGODB_URI: URI, PORT: "65535" }).port, 65535);
});

test("an empty PORT counts as not set", () => {
  assert.equal(readConfig({ MONGODB_URI: URI, PORT: "" }).port, 3000);
});

test("readConfig reads COOKIE_SECURE: off by default, true or false when given, anything else is refused", () => {
  assert.equal(readConfig({ MONGODB_URI: URI }).secureCookies, false);
  assert.equal(readConfig({ MONGODB_URI: URI, COOKIE_SECURE: "" }).secureCookies, false);
  assert.equal(readConfig({ MONGODB_URI: URI, COOKIE_SECURE: "true" }).secureCookies, true);
  assert.equal(readConfig({ MONGODB_URI: URI, COOKIE_SECURE: "false" }).secureCookies, false);
  for (const value of ["TRUE", "1", "yes", "on", " true"]) {
    assert.throws(() => readConfig({ MONGODB_URI: URI, COOKIE_SECURE: value }), /COOKIE_SECURE must be true or false/, value);
  }
});

test("readConfig requires MONGODB_URI", () => {
  for (const env of [{}, { MONGODB_URI: "" }, { MONGODB_URI: "   " }, { MONGODB_URI: undefined }, { MONGODB_URI: 5 }]) {
    assert.throws(() => readConfig(env), /MONGODB_URI must be set/);
  }
});

test("readConfig rejects a PORT that is not a whole number from 1 to 65535", () => {
  for (const port of ["0", "65536", "-1", "80.5", "abc", "08x", "1e3", " 80", "80 ", "123456", "+80"]) {
    assert.throws(() => readConfig({ MONGODB_URI: URI, PORT: port }), /PORT must be a whole number from 1 to 65535/, port);
  }
});

test("readConfig does not change the environment object it is given", () => {
  const env = Object.freeze({ MONGODB_URI: URI, PORT: "81" });
  assert.doesNotThrow(() => readConfig(env));
});

test("OLLAMA_URL is optional: without it there is no model; with it, only the address (origin) is kept", () => {
  assert.equal(readConfig({ MONGODB_URI: URI }).ollamaUrl, null);
  assert.equal(readConfig({ MONGODB_URI: URI, OLLAMA_URL: "" }).ollamaUrl, null);
  assert.equal(readConfig({ MONGODB_URI: URI, OLLAMA_URL: "  http://127.0.0.1:11434/  " }).ollamaUrl, "http://127.0.0.1:11434");
  assert.equal(readConfig({ MONGODB_URI: URI, OLLAMA_URL: "https://models.example.com/some/path?x=1" }).ollamaUrl, "https://models.example.com");
});

test("OLLAMA_URL that is not an http or https address is refused", () => {
  for (const bad of ["127.0.0.1:11434", "ftp://example.com", "not a url", "file:///etc/passwd", "javascript:alert(1)"]) {
    assert.throws(() => readConfig({ MONGODB_URI: URI, OLLAMA_URL: bad }), /OLLAMA_URL must be an http or https address/, bad);
  }
});

test("OLLAMA_MODEL defaults to qwen2.5:3b and is trimmed when given", () => {
  assert.equal(readConfig({ MONGODB_URI: URI }).ollamaModel, "qwen2.5:3b");
  assert.equal(readConfig({ MONGODB_URI: URI, OLLAMA_MODEL: "  llama3.2:3b " }).ollamaModel, "llama3.2:3b");
  assert.equal(readConfig({ MONGODB_URI: URI, OLLAMA_MODEL: "   " }).ollamaModel, "qwen2.5:3b");
});

test("OLLAMA_TIMEOUT_MS: 20000 by default, 1000 to 120000 when given, anything else is refused", () => {
  assert.equal(readConfig({ MONGODB_URI: URI }).ollamaTimeoutMs, 20000);
  assert.equal(readConfig({ MONGODB_URI: URI, OLLAMA_TIMEOUT_MS: "" }).ollamaTimeoutMs, 20000);
  assert.equal(readConfig({ MONGODB_URI: URI, OLLAMA_TIMEOUT_MS: "1000" }).ollamaTimeoutMs, 1000);
  assert.equal(readConfig({ MONGODB_URI: URI, OLLAMA_TIMEOUT_MS: "120000" }).ollamaTimeoutMs, 120000);
  for (const bad of ["999", "120001", "abc", "-5", "1e4", "20.5", "0"]) {
    assert.throws(() => readConfig({ MONGODB_URI: URI, OLLAMA_TIMEOUT_MS: bad }), /OLLAMA_TIMEOUT_MS must be/, bad);
  }
});
