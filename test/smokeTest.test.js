// The smoke test that is run against a deployed address, here run against local servers: one
// that is set up correctly, one with no model and one with a wrong proxy count. It has to pass
// the first and fail the others, with the failing step named.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { startApiTest, startExtraApp, stopApiTest } from "./apiHarness.js";
import { runSmokeTest } from "../scripts/smokeTest.js";
import { AiUnavailableError } from "../src/ai/ollamaClient.js";

// A fake model that answers like a good one for the two questions the smoke test asks.
const goodModel = {
  model: "fake",
  async chatJson({ user, schema }) {
    if (schema.required.length === 1) {
      return { category: "Food" };
    }
    return { description: "Lunch", amount: "450", payer: "me", participants: ["me", "Guest"], category: "Food" };
  },
};
const brokenModel = {
  model: "fake",
  async chatJson() {
    throw new AiUnavailableError("down");
  },
};

let distFolder; // a made-up built client: the smoke test also checks that the page is served
let withModel;
let brokenModelServer;
let withoutModel;
let wrongProxyCount;

before(async () => {
  distFolder = mkdtempSync(path.join(os.tmpdir(), "built-client-"));
  writeFileSync(path.join(distFolder, "index.html"), '<!doctype html><div id="root"></div>');
  withModel = await startApiTest({ aiClient: goodModel, clientDist: distFolder });
  brokenModelServer = await startExtraApp({ aiClient: brokenModel, clientDist: distFolder });
  withoutModel = await startExtraApp({ clientDist: distFolder });
  wrongProxyCount = await startExtraApp({ aiClient: goodModel, trustProxy: 1, clientDist: distFolder });
}, { timeout: 600000 });

after(async () => {
  for (const server of [brokenModelServer, withoutModel, wrongProxyCount]) {
    if (server) {
      await server.stop();
    }
  }
  try {
    if (withModel) {
      await stopApiTest(withModel);
    }
  } finally {
    rmSync(distFolder, { recursive: true, force: true });
  }
});

function failedStep(result) {
  return result.steps.find((step) => !step.ok);
}

test("every step passes against a correctly set up server, and the answers come from the model", async () => {
  const lines = [];
  const result = await runSmokeTest({ baseUrl: withModel.baseUrl, requireModel: true, log: (line) => lines.push(line) });
  assert.equal(result.passed, true, JSON.stringify(failedStep(result)));
  assert.equal(result.steps.length, 9);
  assert.equal(result.suggestionsConfigured, "model");
  assert.ok(lines.some((line) => line.includes("suggestion: a category (source: model)")));
  assert.ok(lines.some((line) => line.includes("refused at attempt 9")));
});

test("it works with a trailing slash on the address", async () => {
  const result = await runSmokeTest({ baseUrl: `${withModel.baseUrl}/` });
  assert.equal(result.passed, true, JSON.stringify(failedStep(result)));
});

test("it leaves nothing behind but the throwaway account: the group is deleted", async () => {
  const before = await withModel.call("GET", "/groups");
  await runSmokeTest({ baseUrl: withModel.baseUrl });
  const after = await withModel.call("GET", "/groups");
  assert.deepEqual(after.body, before.body);
});

test("a server that answers from plain rules passes, unless the model is required", async () => {
  const lenient = await runSmokeTest({ baseUrl: withoutModel.baseUrl });
  assert.equal(lenient.passed, true, JSON.stringify(failedStep(lenient)));
  assert.equal(lenient.suggestionsConfigured, "rules");

  const strict = await runSmokeTest({ baseUrl: withoutModel.baseUrl, requireModel: true });
  assert.equal(strict.passed, false);
  assert.match(failedStep(strict).name, /category/);
  assert.match(failedStep(strict).detail, /fallback, not from the model/);
});

test("a model that is down is caught by requireModel: its answers come from the fallback", async () => {
  const strict = await runSmokeTest({ baseUrl: brokenModelServer.baseUrl, requireModel: true });
  assert.equal(strict.passed, false);
  assert.match(failedStep(strict).detail, /fallback/);
  const lenient = await runSmokeTest({ baseUrl: brokenModelServer.baseUrl });
  assert.equal(lenient.passed, true, "the application still works without the model");
});

test("a wrong proxy count is caught: forged addresses get around the login limit", async () => {
  const result = await runSmokeTest({ baseUrl: wrongProxyCount.baseUrl });
  assert.equal(result.passed, false);
  assert.match(failedStep(result).name, /forged forwarding headers/);
  assert.match(failedStep(result).detail, /all let through/);
});

test("an address that does not answer fails the first step and stops", async () => {
  const result = await runSmokeTest({ baseUrl: "http://127.0.0.1:1" });
  assert.equal(result.passed, false);
  assert.equal(result.steps.length, 1);
  assert.match(result.steps[0].name, /health/);
});

test("the throwaway email address, password and cookie are never in what is logged", async () => {
  const lines = [];
  await runSmokeTest({ baseUrl: withModel.baseUrl, log: (line) => lines.push(line) });
  const everything = lines.join("\n");
  assert.ok(!everything.includes("@"), "no email address");
  assert.ok(!/[0-9a-f]{12,}/i.test(everything), "no random value such as a password or a cookie");
  assert.equal(lines.length, 9);
});

// ---------- the smoke test must notice a deployment that is wrong ----------
// Each case runs the check against the good server, but lets `tweak` change one thing about what
// the check sees. `tweak(url, options, send)` returns a replacement Response, or undefined to
// let the real request through.

async function runWithTweak(tweak, address = withModel.baseUrl) {
  const fetchImpl = async (url, options = {}) => {
    const real = (target) => fetch(String(target).replace(address, withModel.baseUrl), options);
    return (await tweak(String(url), options, real)) ?? real(url);
  };
  return runSmokeTest({ baseUrl: address, fetchImpl });
}

function copyWith(response, { status, headers, body }) {
  const merged = new Headers(response.headers);
  for (const [name, value] of Object.entries(headers ?? {})) {
    if (value === null) merged.delete(name);
    else merged.set(name, value);
  }
  return new Response(body ?? null, { status: status ?? response.status, headers: merged });
}

test("a server whose health check fails is reported", async () => {
  const result = await runWithTweak(async (url) => (url.endsWith("/health") ? new Response("{}", { status: 503 }) : undefined));
  assert.equal(result.passed, false);
  assert.match(failedStep(result).name, /health/);
});

test("a page without the content security policy or the nosniff header is reported", async () => {
  for (const missing of ["content-security-policy", "x-content-type-options"]) {
    const result = await runWithTweak(async (url, options, real) => {
      if (url.endsWith("/") && !url.includes("/health")) {
        const response = await real(url);
        return copyWith(response, { headers: { [missing]: null }, body: await response.text() });
      }
      return undefined;
    });
    assert.equal(result.passed, false, missing);
    assert.match(failedStep(result).name, /web page/, missing);
  }
});

test("an https address that does not send Strict-Transport-Security is reported", async () => {
  const fake = "https://app.example.test";
  const result = await runWithTweak(async (url, options, real) => (url.startsWith(fake) ? real(url.replace(fake, withModel.baseUrl)) : undefined), fake);
  assert.equal(result.passed, false);
  assert.match(failedStep(result).name, /web page/);
  assert.match(failedStep(result).detail, /HSTS/);
});

test("balances that are wrong are reported", async () => {
  const result = await runWithTweak(async (url, options, real) => {
    if (url.endsWith("/balances")) {
      const response = await real(url);
      const body = await response.json();
      body.balances = body.balances.map((entry) => ({ ...entry, balancePaise: 0 }));
      return copyWith(response, { body: JSON.stringify(body) });
    }
    return undefined;
  });
  assert.equal(result.passed, false);
  assert.match(failedStep(result).name, /data/);
});

test("a server that refuses its own origin, or accepts another website's, is reported", async () => {
  const origin = new URL(withModel.baseUrl).origin;
  const refusesOwn = await runWithTweak(async (url, options) =>
    url.endsWith("/auth/login") && options.headers?.Origin === origin ? new Response("{}", { status: 403 }) : undefined);
  assert.equal(refusesOwn.passed, false);
  assert.match(failedStep(refusesOwn).name, /same origin/);

  const acceptsOther = await runWithTweak(async (url, options) =>
    url.endsWith("/auth/login") && options.headers?.Origin === "https://other-site.example" ? new Response("{}", { status: 401 }) : undefined);
  assert.equal(acceptsOther.passed, false);
  assert.match(failedStep(acceptsOther).name, /same origin/);
});

test("a group that cannot be deleted at the end is reported", async () => {
  const result = await runWithTweak(async (url, options) => (options.method === "DELETE" ? new Response("{}", { status: 500 }) : undefined));
  assert.equal(result.passed, false);
  assert.match(failedStep(result).name, /clean-up/);
});

test("a draft that is not an expense is reported by the draft step", async () => {
  const result = await runWithTweak(async (url, options, real) => {
    if (url.endsWith("/suggestions/draft")) {
      const response = await real(url);
      const body = await response.json();
      return copyWith(response, { body: JSON.stringify({ ...body, kind: "payment" }) });
    }
    return undefined;
  });
  assert.equal(result.passed, false);
  assert.match(failedStep(result).name, /draft/);
  assert.match(failedStep(result).detail, /not an expense/);
});
