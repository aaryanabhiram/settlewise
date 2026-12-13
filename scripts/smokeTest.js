// A check of a running Settlewise address, from the outside, the way a visitor would use it. It
// makes a throwaway account (a random address on example.com and a random password that is
// never printed), uses the application, and removes the group it made. It is run by hand
// against a deployed address (see docs/deployment.md) and by a test against a local server.
//
// What it checks, in order:
//   1. /health answers "ok" (the database is connected)
//   2. the web page is served, with the security headers (HSTS only when the address is https)
//   3. an account can be made, and a group, an expense and its balances saved and read back
//   4. the category and draft suggestions answer, and where each answer came from: "model"
//      (the language model) or "fallback" (plain rules). With `requireModel` a fallback is a
//      failure, which is how a live check proves that the hosted model is really used.
//   5. the same-origin check works behind the host's proxy: a browser-style request that names
//      the application's own address is accepted, one that names another website is refused
//   6. forged forwarding headers do not help someone guess passwords: ten wrong logins, each
//      claiming to come from a different address, are still stopped by the limit.

import { randomBytes } from "node:crypto";

const FAILED_LOGINS_TO_TRY = 10; // the limit is 8 failures; the 9th attempt must be refused

function randomText(bytes) {
  return randomBytes(bytes).toString("hex");
}

// Sends requests to one address and keeps the login cookie between them.
function createSession(baseUrl, fetchImpl) {
  let cookie = null;
  return async function send(method, path, { body, headers = {} } = {}) {
    const allHeaders = { ...headers };
    if (body !== undefined) {
      allHeaders["Content-Type"] = "application/json";
    }
    if (cookie !== null) {
      allHeaders.Cookie = cookie;
    }
    const response = await fetchImpl(baseUrl + path, {
      method,
      headers: allHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookie = response.headers.get("set-cookie");
    if (setCookie !== null) {
      cookie = setCookie.split(";")[0];
    }
    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // not JSON (the web page)
    }
    return { status: response.status, headers: response.headers, text, json };
  };
}

function expect(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

// Returns { passed, steps: [{ name, ok, detail }] }. `log` receives one line per step.
// `fetchImpl` is for tests.
export async function runSmokeTest({ baseUrl, requireModel = false, log = () => {}, fetchImpl = globalThis.fetch }) {
  const address = baseUrl.replace(/\/+$/, "");
  const https = address.startsWith("https://");
  const send = createSession(address, fetchImpl);
  const steps = [];
  const context = {};

  async function step(name, action) {
    try {
      const detail = (await action()) ?? "";
      steps.push({ name, ok: true, detail });
      log(`ok    ${name}${detail === "" ? "" : ` (${detail})`}`);
      return true;
    } catch (error) {
      steps.push({ name, ok: false, detail: error.message });
      log(`FAIL  ${name}: ${error.message}`);
      return false;
    }
  }

  const steps_to_run = [
    ["health: the server is up and the database is connected", async () => {
      const response = await send("GET", "/health");
      expect(response.status === 200 && response.json?.status === "ok", `answered ${response.status}`);
      context.configured = response.json.suggestions;
      return `suggestions configured: ${context.configured}`;
    }],

    ["web page: the application is served with its security headers", async () => {
      const page = await send("GET", "/");
      expect(page.status === 200, `answered ${page.status}`);
      expect(/text\/html/.test(page.headers.get("content-type") ?? ""), "not an HTML page");
      expect(page.text.includes('id="root"'), "the page has no application root");
      expect(/script-src 'self'/.test(page.headers.get("content-security-policy") ?? ""), "no content security policy");
      expect(page.headers.get("x-content-type-options") === "nosniff", "no nosniff header");
      if (https) {
        expect(/max-age=\d+/.test(page.headers.get("strict-transport-security") ?? ""), "no HSTS header over https");
      }
    }],

    ["account: a throwaway account is made", async () => {
      const response = await send("POST", "/auth/register", {
        body: { email: `smoke-${randomText(6)}@example.com`, displayName: "Smoke Test", password: randomText(16) },
      });
      expect(response.status === 201, `answered ${response.status}`);
    }],

    ["data: a group and an expense are saved and the balances read back", async () => {
      const group = await send("POST", "/groups", { body: { name: "Smoke test", memberNames: ["Guest"] } });
      expect(group.status === 201, `creating the group answered ${group.status}`);
      context.groupId = group.json.id;
      const [me, guest] = group.json.members;
      context.me = me;
      context.guest = guest;
      const expense = await send("POST", `/groups/${context.groupId}/expenses`, {
        body: {
          description: "Smoke dinner",
          payerId: me.id,
          totalPaise: 90000,
          shares: [
            { memberId: me.id, amountPaise: 45000 },
            { memberId: guest.id, amountPaise: 45000 },
          ],
          category: "Food",
        },
      });
      expect(expense.status === 201, `adding the expense answered ${expense.status}`);
      const balances = await send("GET", `/groups/${context.groupId}/balances`);
      expect(balances.status === 200, `reading the balances answered ${balances.status}`);
      const guestBalance = balances.json.balances.find((entry) => entry.memberId === guest.id);
      expect(guestBalance?.balancePaise === -45000, "the guest's balance is not -45000 paise");
    }],

    ["suggestion: a category", async () => {
      const response = await send("POST", `/groups/${context.groupId}/suggestions/category`, { body: { description: "Dinner at the new restaurant" } });
      expect(response.status === 200, `answered ${response.status}`);
      expect(response.json.category === "Food", `suggested ${response.json.category}`);
      expect(!requireModel || response.json.source === "model", `the answer came from ${response.json.source}, not from the model`);
      return `source: ${response.json.source}`;
    }],

    ["suggestion: a draft expense", async () => {
      const response = await send("POST", `/groups/${context.groupId}/suggestions/draft`, { body: { text: "lunch 450 with Guest" } });
      expect(response.status === 200, `answered ${response.status}`);
      expect(response.json.kind === "expense", `the draft is a ${response.json.kind}, not an expense`);
      expect(response.json.amountText === "450", `amount was ${JSON.stringify(response.json.amountText)}`);
      expect(response.json.participantIds.includes(context.guest.id), "the guest is not in the draft");
      expect(!requireModel || response.json.source === "model", `the answer came from ${response.json.source}, not from the model`);
      return `source: ${response.json.source}`;
    }],

    ["same origin: this address is accepted as the origin and another website is refused", async () => {
      const origin = new URL(address).origin;
      const wrongLogin = (claimedOrigin) =>
        send("POST", "/auth/login", { body: { email: `nobody-${randomText(6)}@example.com`, password: randomText(8) }, headers: { Origin: claimedOrigin } });
      const own = await wrongLogin(origin);
      expect(own.status === 401, `a request from the application's own address answered ${own.status} (a forwarded Host header may have been changed)`);
      const other = await wrongLogin("https://other-site.example");
      expect(other.status === 403, `a request from another website answered ${other.status}, not 403`);
    }],

    ["limits: forged forwarding headers do not get around the login limit", async () => {
      const email = `nobody-${randomText(6)}@example.com`;
      const anonymous = createSession(address, fetchImpl);
      let refusedAt = null;
      for (let attempt = 1; attempt <= FAILED_LOGINS_TO_TRY && refusedAt === null; attempt += 1) {
        const response = await anonymous("POST", "/auth/login", {
          body: { email, password: randomText(8) },
          headers: { "X-Forwarded-For": `203.0.113.${attempt}` },
        });
        if (response.status === 429) {
          refusedAt = attempt;
        } else {
          expect(response.status === 401, `a wrong login answered ${response.status}`);
        }
      }
      expect(refusedAt !== null, `${FAILED_LOGINS_TO_TRY} wrong logins with different forged addresses were all let through`);
      return `refused at attempt ${refusedAt}`;
    }],

    ["clean-up: the group is deleted and the session ends", async () => {
      const deleted = await send("DELETE", `/groups/${context.groupId}`);
      expect(deleted.status === 200, `deleting answered ${deleted.status}`);
      await send("POST", "/auth/logout");
    }],
  ];

  let healthy = true;
  for (const [name, action] of steps_to_run) {
    if (!healthy) {
      break; // later steps need the earlier ones
    }
    healthy = await step(name, action);
  }
  return { passed: healthy, steps, suggestionsConfigured: context.configured ?? null };
}
