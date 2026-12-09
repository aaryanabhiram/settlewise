// The settings added for running on a host: a hosted language model, the number of proxies in
// front of the server, and the folder of the built client.

import { test } from "node:test";
import assert from "node:assert/strict";

import { readConfig } from "../src/config.js";

const URI = "mongodb://127.0.0.1:27017/expenses";
const HOSTED = { AI_BASE_URL: "https://api.example.com/openai/v1", AI_API_KEY: "secret-key-value", AI_MODEL: "small-model" };

function config(extra) {
  return readConfig({ MONGODB_URI: URI, ...extra });
}

test("a hosted model needs its address, key and model name together", () => {
  const result = config(HOSTED);
  assert.equal(result.aiBaseUrl, "https://api.example.com/openai/v1");
  assert.equal(result.aiApiKey, "secret-key-value");
  assert.equal(result.aiModel, "small-model");
  assert.equal(result.aiJsonMode, "json_object");
  assert.equal(result.aiTimeoutMs, 20000);
  assert.throws(() => config({ ...HOSTED, AI_API_KEY: "" }), /AI_API_KEY must be set/);
  assert.throws(() => config({ ...HOSTED, AI_API_KEY: undefined }), /AI_API_KEY must be set/);
  assert.throws(() => config({ ...HOSTED, AI_MODEL: "  " }), /AI_MODEL must be set/);
});

test("without AI_BASE_URL the key and model are ignored and no hosted model is configured", () => {
  const result = config({ AI_API_KEY: "k", AI_MODEL: "m" });
  assert.equal(result.aiBaseUrl, null);
  assert.equal(result.aiApiKey, null);
  assert.equal(result.aiModel, null);
});

test("the hosted address is trimmed and loses its trailing slash", () => {
  assert.equal(config({ ...HOSTED, AI_BASE_URL: "  https://api.example.com/openai/v1/  " }).aiBaseUrl, "https://api.example.com/openai/v1");
});

test("the hosted address must be https, except for this computer, and carry nothing extra", () => {
  assert.equal(config({ ...HOSTED, AI_BASE_URL: "http://127.0.0.1:9999/v1" }).aiBaseUrl, "http://127.0.0.1:9999/v1");
  assert.equal(config({ ...HOSTED, AI_BASE_URL: "http://localhost:9999/v1" }).aiBaseUrl, "http://localhost:9999/v1");
  for (const bad of [
    "http://api.example.com/v1",
    "ftp://api.example.com/v1",
    "api.example.com/v1",
    "https://user:pass@api.example.com/v1",
    "https://api.example.com/v1?key=abc",
    "https://api.example.com/v1#part",
  ]) {
    assert.throws(() => config({ ...HOSTED, AI_BASE_URL: bad }), /AI_BASE_URL must be/, bad);
  }
});

test("an error about the hosted settings never contains the key", () => {
  for (const extra of [{ AI_BASE_URL: "http://api.example.com/v1" }, { AI_MODEL: "" }, { AI_JSON_MODE: "xml" }, { AI_TIMEOUT_MS: "5" }]) {
    assert.throws(
      () => config({ ...HOSTED, ...extra }),
      (error) => !error.message.includes("secret-key-value"),
      JSON.stringify(extra),
    );
  }
});

test("AI_JSON_MODE is json_object (default) or json_schema, nothing else", () => {
  assert.equal(config({ ...HOSTED, AI_JSON_MODE: "json_schema" }).aiJsonMode, "json_schema");
  assert.equal(config({ ...HOSTED, AI_JSON_MODE: "" }).aiJsonMode, "json_object");
  assert.throws(() => config({ ...HOSTED, AI_JSON_MODE: "JSON_OBJECT" }), /AI_JSON_MODE must be json_object or json_schema/);
});

test("AI_TIMEOUT_MS is 1000 to 120000 and has its own name in the error", () => {
  assert.equal(config({ ...HOSTED, AI_TIMEOUT_MS: "8000" }).aiTimeoutMs, 8000);
  for (const bad of ["999", "120001", "abc", "1e4", "-5000"]) {
    assert.throws(() => config({ ...HOSTED, AI_TIMEOUT_MS: bad }), /AI_TIMEOUT_MS must be a whole number of milliseconds/, bad);
  }
  assert.throws(() => config({ OLLAMA_TIMEOUT_MS: "5" }), /OLLAMA_TIMEOUT_MS must be/);
});

test("OLLAMA_URL and AI_BASE_URL together are refused: one model at a time", () => {
  assert.throws(() => config({ ...HOSTED, OLLAMA_URL: "http://127.0.0.1:11434" }), /cannot both be set/);
});

test("TRUST_PROXY is a whole number from 0 to 5 and 0 by default", () => {
  assert.equal(config({}).trustProxy, 0);
  assert.equal(config({ TRUST_PROXY: "" }).trustProxy, 0);
  assert.equal(config({ TRUST_PROXY: "1" }).trustProxy, 1);
  assert.equal(config({ TRUST_PROXY: "5" }).trustProxy, 5);
  for (const bad of ["6", "-1", "true", "1.5", "10", " 1", "01"]) {
    assert.throws(() => config({ TRUST_PROXY: bad }), /TRUST_PROXY must be a whole number from 0 to 5/, bad);
  }
});

test("AI_MAX_TOKENS is 100 to 8000 (300 by default) and AI_REASONING_EFFORT is low, medium or high (none by default)", () => {
  assert.equal(config(HOSTED).aiMaxTokens, 300);
  assert.equal(config(HOSTED).aiReasoningEffort, null);
  assert.equal(config({ ...HOSTED, AI_MAX_TOKENS: "2000" }).aiMaxTokens, 2000);
  assert.equal(config({ ...HOSTED, AI_MAX_TOKENS: "100" }).aiMaxTokens, 100);
  assert.equal(config({ ...HOSTED, AI_MAX_TOKENS: "8000" }).aiMaxTokens, 8000);
  for (const bad of ["99", "8001", "abc", "1e3", "-300", "30000"]) {
    assert.throws(() => config({ ...HOSTED, AI_MAX_TOKENS: bad }), /AI_MAX_TOKENS must be a whole number from 100 to 8000/, bad);
  }
  for (const effort of ["low", "medium", "high"]) {
    assert.equal(config({ ...HOSTED, AI_REASONING_EFFORT: effort }).aiReasoningEffort, effort);
  }
  for (const bad of ["LOW", "none", "1"]) {
    assert.throws(() => config({ ...HOSTED, AI_REASONING_EFFORT: bad }), /AI_REASONING_EFFORT must be low, medium or high/, bad);
  }
});

test("HOST must look like an address or a host name: a stray character is refused with a message", () => {
  for (const good of ["0.0.0.0", "127.0.0.1", "localhost", "::", "::1", "[::1]", "my-host.example.com"]) {
    assert.equal(config({ HOST: good }).host, good, good);
  }
  for (const bad of ["0.0.0.0\u200b", "0.0.0.0 x", "host name", "a/b", "0.0.0.0;", "https://host"]) {
    assert.throws(() => config({ HOST: bad }), /HOST must be an IP address or a host name/, JSON.stringify(bad));
  }
});

test("LOG_ADDRESSES is false by default, true or false when given, and nothing else", () => {
  assert.equal(config({}).logAddresses, false);
  assert.equal(config({ LOG_ADDRESSES: "" }).logAddresses, false);
  assert.equal(config({ LOG_ADDRESSES: "true" }).logAddresses, true);
  assert.equal(config({ LOG_ADDRESSES: "false" }).logAddresses, false);
  for (const bad of ["TRUE", "1", "yes", " true"]) {
    assert.throws(() => config({ LOG_ADDRESSES: bad }), /LOG_ADDRESSES must be true or false/, bad);
  }
});

test("CLIENT_DIST is trimmed when given and null otherwise", () => {
  assert.equal(config({}).clientDist, null);
  assert.equal(config({ CLIENT_DIST: "   " }).clientDist, null);
  assert.equal(config({ CLIENT_DIST: " client/dist " }).clientDist, "client/dist");
});
