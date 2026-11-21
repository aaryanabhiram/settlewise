import { test } from "node:test";
import assert from "node:assert/strict";

import { SESSION_COOKIE_NAME, clearedSessionCookie, parseCookies, sessionCookie } from "../src/auth/cookies.js";

test("parseCookies reads name=value pairs separated by semicolons", () => {
  assert.deepEqual(parseCookies("a=1; sid=abc_DEF-123; b=2"), { a: "1", sid: "abc_DEF-123", b: "2" });
});

test("parseCookies copes with extra spaces and values that contain equals signs", () => {
  assert.deepEqual(parseCookies("  a = 1 ;b=x=y=z"), { a: "1", b: "x=y=z" });
});

test("parseCookies ignores pieces that are not name=value and empty names", () => {
  assert.deepEqual(parseCookies("novalue; =orphan; ok=1;;"), { ok: "1" });
});

test("parseCookies keeps the first value when a name appears twice", () => {
  assert.deepEqual(parseCookies("sid=first; sid=second"), { sid: "first" });
});

test("parseCookies gives an empty object when there is no header or it is not text", () => {
  for (const value of [undefined, null, "", 5, []]) {
    assert.deepEqual(parseCookies(value), {});
  }
});

test("parseCookies does not let a cookie called __proto__ change Object.prototype", () => {
  const cookies = parseCookies("__proto__=polluted; constructor=x");
  assert.equal({}.polluted, undefined);
  assert.equal(Object.getPrototypeOf(cookies), Object.prototype);
  assert.equal(Object.prototype.hasOwnProperty.call(cookies, "constructor"), true);
});

test("the login cookie is HttpOnly, SameSite=Lax, for the whole site, and lasts as long as the session", () => {
  const cookie = sessionCookie("TOKEN", { maxAgeSeconds: 2592000, secure: false });
  assert.deepEqual(cookie.split("; "), [`${SESSION_COOKIE_NAME}=TOKEN`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=2592000"]);
});

test("the login cookie is marked Secure only when asked", () => {
  assert.ok(sessionCookie("T", { maxAgeSeconds: 10, secure: true }).split("; ").includes("Secure"));
  assert.ok(!sessionCookie("T", { maxAgeSeconds: 10, secure: false }).includes("Secure"));
});

test("the cookie that ends a session is empty, already expired, and has the same protections", () => {
  const cleared = clearedSessionCookie({ secure: false });
  assert.deepEqual(cleared.split("; "), [`${SESSION_COOKIE_NAME}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"]);
  assert.ok(clearedSessionCookie({ secure: true }).split("; ").includes("Secure"));
});

test("a cookie written by sessionCookie is read back by parseCookies", () => {
  const written = sessionCookie("abcDEF123-_", { maxAgeSeconds: 60, secure: false });
  assert.equal(parseCookies(written.split("; ")[0])[SESSION_COOKIE_NAME], "abcDEF123-_");
});
