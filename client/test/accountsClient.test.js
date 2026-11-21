import { describe, test, expect, vi } from "vitest";
import { createApiClient } from "../src/api/client.js";

// A stand-in for fetch that records the request and answers with a prepared response.
function fakeFetch(status, body) {
  const calls = [];
  const fetchImpl = vi.fn(async (url, options) => {
    calls.push({ url, options });
    const text = body === undefined ? "" : JSON.stringify(body);
    return { ok: status >= 200 && status < 300, status, text: async () => text };
  });
  return { fetchImpl, calls };
}

const id = "0123456789abcdef01234567";
const user = { id, email: "asha@example.com", displayName: "Asha" };

describe("accounts", () => {
  test("register: POST /auth/register with the three fields; returns the user", async () => {
    const { fetchImpl, calls } = fakeFetch(201, { user });
    const result = await createApiClient({ fetchImpl }).register({ email: "asha@example.com", displayName: "Asha", password: "correct horse battery" });
    expect(result).toEqual(user);
    expect(calls[0].url).toBe("/auth/register");
    expect(calls[0].options.method).toBe("POST");
    expect(calls[0].options.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(calls[0].options.body)).toEqual({ email: "asha@example.com", displayName: "Asha", password: "correct horse battery" });
  });

  test("login: POST /auth/login with the address and password; returns the user", async () => {
    const { fetchImpl, calls } = fakeFetch(200, { user });
    expect(await createApiClient({ fetchImpl }).login("asha@example.com", "pw")).toEqual(user);
    expect(calls[0].url).toBe("/auth/login");
    expect(JSON.parse(calls[0].options.body)).toEqual({ email: "asha@example.com", password: "pw" });
  });

  test("logout: POST /auth/logout with no body", async () => {
    const { fetchImpl, calls } = fakeFetch(200, { loggedOut: true });
    await createApiClient({ fetchImpl }).logout();
    expect(calls[0]).toEqual({ url: "/auth/logout", options: { method: "POST" } });
  });

  test("getMe: GET /auth/me; returns the user", async () => {
    const { fetchImpl, calls } = fakeFetch(200, { user });
    expect(await createApiClient({ fetchImpl }).getMe()).toEqual(user);
    expect(calls[0]).toEqual({ url: "/auth/me", options: { method: "GET" } });
  });

  test("a 401 becomes an ApiError with status 401, the API's code and its message", async () => {
    const { fetchImpl } = fakeFetch(401, { error: { code: "unauthenticated", message: "not logged in" } });
    await expect(createApiClient({ fetchImpl }).getMe()).rejects.toMatchObject({ name: "ApiError", status: 401, code: "unauthenticated", message: "not logged in" });
  });

  test("429 (too many attempts) and 403 keep the API's own message", async () => {
    const limited = fakeFetch(429, { error: { code: "rate_limited", message: "too many failed attempts; wait a while and try again" } });
    await expect(createApiClient({ fetchImpl: limited.fetchImpl }).login("a@b.co", "x")).rejects.toMatchObject({
      status: 429,
      code: "rate_limited",
      message: expect.stringMatching(/too many failed attempts/),
    });
    const forbidden = fakeFetch(403, { error: { code: "forbidden", message: "requests from other websites are not accepted" } });
    await expect(createApiClient({ fetchImpl: forbidden.fetchImpl }).logout()).rejects.toMatchObject({ status: 403, code: "forbidden" });
  });

  test("addMemberByEmail: POST to the members route with { email } (and addMember still sends { name })", async () => {
    const { fetchImpl, calls } = fakeFetch(201, { id });
    const api = createApiClient({ fetchImpl });
    await api.addMemberByEmail(id, "bela@example.com");
    await api.addMember(id, "Dev");
    expect(calls[0].url).toBe(`/groups/${id}/members`);
    expect(JSON.parse(calls[0].options.body)).toEqual({ email: "bela@example.com" });
    expect(JSON.parse(calls[1].options.body)).toEqual({ name: "Dev" });
  });

  test("a network failure during login is just a network error: the message does not contain the password", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(createApiClient({ fetchImpl }).login("a@b.co", "secret password")).rejects.toMatchObject({
      status: 0,
      code: "network_error",
      message: expect.not.stringContaining("secret"),
    });
  });
});
