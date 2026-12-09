// Serving the built client and the security headers, over real HTTP. One server has a (small,
// made-up) built client and the Secure cookie setting (= served over HTTPS); a second one, on the
// same database, has neither.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { startApiTest, startExtraApp, stopApiTest } from "./apiHarness.js";
import { createApp } from "../src/api/app.js";

let hosted; // client served, secure cookies on, a fake model
let plain; // API only, secure cookies off, no model
let distFolder;

const INDEX = '<!doctype html><html><body><div id="root"></div><script type="module" src="/assets/app-1a2b3c.js"></script></body></html>';

before(async () => {
  distFolder = mkdtempSync(path.join(os.tmpdir(), "built-client-"));
  mkdirSync(path.join(distFolder, "assets"));
  writeFileSync(path.join(distFolder, "index.html"), INDEX);
  writeFileSync(path.join(distFolder, "assets", "app-1a2b3c.js"), "console.log('app');");
  writeFileSync(path.join(distFolder, ".hidden"), "secret");
  hosted = await startApiTest({ clientDist: distFolder, secureCookies: true, aiClient: { model: "fake", chatJson: async () => ({}) } });
  plain = await startExtraApp();
}, { timeout: 600000 });

after(async () => {
  try {
    if (plain) await plain.stop();
  } finally {
    try {
      if (hosted) await stopApiTest(hosted);
    } finally {
      rmSync(distFolder, { recursive: true, force: true });
    }
  }
});

// ---------- the built client ----------

test("the page at / is served without a login, as HTML that must always be fetched again", async () => {
  const response = await hosted.anonymousCall("GET", "/");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/html/);
  assert.equal(response.text, INDEX);
  assert.equal(response.headers.get("cache-control"), "no-cache");
});

test("files in /assets are served without a login and may be kept for a year", async () => {
  const response = await hosted.anonymousCall("GET", "/assets/app-1a2b3c.js");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /javascript/);
  assert.equal(response.text, "console.log('app');");
  assert.equal(response.headers.get("cache-control"), "public, max-age=31536000, immutable");
});

test("the API still answers with no-store and still needs a login", async () => {
  const response = await hosted.anonymousCall("GET", "/groups");
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const signedIn = await hosted.call("GET", "/groups");
  assert.equal(signedIn.status, 200);
  assert.equal(signedIn.headers.get("cache-control"), "no-store");
});

test("a file that does not exist is not answered with the page: it is the API's JSON refusal", async () => {
  const response = await hosted.anonymousCall("GET", "/assets/missing.js");
  assert.equal(response.status, 401);
  assert.equal(response.body.error.code, "unauthenticated");
  const signedIn = await hosted.call("GET", "/assets/missing.js");
  assert.equal(signedIn.status, 404);
  assert.equal(signedIn.body.error.code, "not_found");
});

test("files outside the folder and hidden files are not served", async () => {
  for (const url of ["/.hidden", "/../package.json", "/%2e%2e/package.json", "/assets/../../package.json", "/assets/%2e%2e%2f%2e%2e%2fpackage.json"]) {
    const response = await fetch(hosted.baseUrl + url);
    const text = await response.text();
    assert.notEqual(response.status, 200, url);
    assert.ok(!text.includes("secret") && !text.includes('"name": "settlewise"'), url);
  }
});

test("without a built client the server serves the API only: / is a refusal, not a page", async () => {
  const response = await plain.anonymousCall("GET", "/");
  assert.equal(response.status, 401);
  assert.equal(response.body.error.code, "unauthenticated");
});

test("a CLIENT_DIST folder without index.html is refused when the application is built", () => {
  const empty = mkdtempSync(path.join(os.tmpdir(), "no-client-"));
  try {
    assert.throws(() => createApp({ clientDist: empty }), /has no index\.html: build the client first/);
    assert.throws(() => createApp({ clientDist: path.join(empty, "missing") }), /build the client first/);
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});

// ---------- security headers ----------

const EVERYWHERE = [
  ["content-security-policy", /default-src 'none'.*script-src 'self'.*style-src 'self'.*frame-ancestors 'none'/],
  ["x-content-type-options", /^nosniff$/],
  ["referrer-policy", /^no-referrer$/],
  ["cross-origin-opener-policy", /^same-origin$/],
  ["permissions-policy", /camera=\(\)/],
];

test("every kind of response carries the security headers: the page, a file, the API, an error and /health", async () => {
  const paths = ["/", "/assets/app-1a2b3c.js", "/health", "/groups", "/no/such/route"];
  for (const server of [hosted, plain]) {
    for (const url of paths) {
      const response = await server.anonymousCall("GET", url);
      for (const [name, pattern] of EVERYWHERE) {
        assert.match(response.headers.get(name) ?? "", pattern, `${name} on ${url}`);
      }
    }
  }
});

test("the content security policy allows nothing from other websites", async () => {
  const policy = (await hosted.anonymousCall("GET", "/")).headers.get("content-security-policy");
  assert.ok(!/unsafe-inline|unsafe-eval|https?:|\*/.test(policy), policy);
  for (const directive of ["script-src 'self'", "connect-src 'self'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'", "style-src 'self'", "img-src 'self' data:"]) {
    assert.ok(policy.split("; ").includes(directive), directive);
  }
});

test("HSTS is sent when the application is served over HTTPS (Secure cookies) and not otherwise", async () => {
  assert.equal((await hosted.anonymousCall("GET", "/")).headers.get("strict-transport-security"), "max-age=31536000");
  assert.equal((await hosted.anonymousCall("GET", "/groups")).headers.get("strict-transport-security"), "max-age=31536000");
  assert.equal((await plain.anonymousCall("GET", "/")).headers.get("strict-transport-security"), null);
});

test("the framework is not announced", async () => {
  assert.equal((await hosted.anonymousCall("GET", "/")).headers.get("x-powered-by"), null);
});

// ---------- /health ----------

test("/health says whether a model is configured, without saying which or how", async () => {
  const withModel = await hosted.anonymousCall("GET", "/health");
  assert.deepEqual(withModel.body, { status: "ok", suggestions: "model" });
  const without = await plain.anonymousCall("GET", "/health");
  assert.deepEqual(without.body, { status: "ok", suggestions: "rules" });
});
