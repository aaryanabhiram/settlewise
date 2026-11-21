import { test } from "node:test";
import assert from "node:assert/strict";

import { readConfig } from "../src/config.js";

const URI = "mongodb://127.0.0.1:27017/expenses";

test("readConfig returns the uri, the default port 3000 and the local-only host", () => {
  assert.deepEqual(readConfig({ MONGODB_URI: URI }), { databaseUri: URI, port: 3000, host: "127.0.0.1", secureCookies: false });
});

test("HOST is optional: used when given (trimmed), the local-only default otherwise", () => {
  assert.equal(readConfig({ MONGODB_URI: URI, HOST: "0.0.0.0" }).host, "0.0.0.0");
  assert.equal(readConfig({ MONGODB_URI: URI, HOST: "  localhost " }).host, "localhost");
  assert.equal(readConfig({ MONGODB_URI: URI, HOST: "" }).host, "127.0.0.1");
  assert.equal(readConfig({ MONGODB_URI: URI, HOST: "   " }).host, "127.0.0.1");
});

test("readConfig uses PORT when it is given, and trims the uri", () => {
  assert.deepEqual(readConfig({ MONGODB_URI: `  ${URI}  `, PORT: "8080" }), { databaseUri: URI, port: 8080, host: "127.0.0.1", secureCookies: false });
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
