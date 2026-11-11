import { describe, test, expect, vi } from "vitest";
import { createApiClient, ApiError, SERVER_TROUBLE_MESSAGE } from "../src/api/client.js";

// A stand-in for fetch that records the request and answers with a prepared response.
function fakeFetch(status, body) {
  const calls = [];
  const fetchImpl = vi.fn(async (url, options) => {
    calls.push({ url, options });
    const text = body === undefined ? "" : typeof body === "string" ? body : JSON.stringify(body);
    return { ok: status >= 200 && status < 300, status, text: async () => text };
  });
  return { fetchImpl, calls };
}

const id = "0123456789abcdef01234567";

describe("requests: what is sent", () => {
  test("listGroups: GET /groups, with ?limit only when given; returns the list", async () => {
    const { fetchImpl, calls } = fakeFetch(200, { groups: [{ id }] });
    const api = createApiClient({ fetchImpl });
    expect(await api.listGroups()).toEqual([{ id }]);
    await api.listGroups(5);
    expect(calls[0]).toEqual({ url: "/groups", options: { method: "GET" } });
    expect(calls[1].url).toBe("/groups?limit=5");
  });

  test("createGroup: POST /groups with a JSON body and the JSON content type", async () => {
    const { fetchImpl, calls } = fakeFetch(201, { id });
    await createApiClient({ fetchImpl }).createGroup("Goa", ["Asha", "Bela"]);
    expect(calls[0].url).toBe("/groups");
    expect(calls[0].options.method).toBe("POST");
    expect(calls[0].options.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(calls[0].options.body)).toEqual({ name: "Goa", memberNames: ["Asha", "Bela"] });
  });

  test("a request without a body sends no body and no content type", async () => {
    const { fetchImpl, calls } = fakeFetch(200, { id });
    await createApiClient({ fetchImpl }).voidSettlement(id);
    expect(calls[0]).toEqual({ url: `/settlements/${id}/void`, options: { method: "POST" } });
  });

  test("the paths of every method", async () => {
    const { fetchImpl, calls } = fakeFetch(200, { groups: [], balances: [], payments: [], expenses: [], settlements: [] });
    const api = createApiClient({ fetchImpl });
    await api.getGroup(id);
    await api.addMember(id, "Dina");
    await api.getBalances(id);
    await api.getSuggestedPayments(id);
    await api.listExpenses(id, { limit: 200, includeVoided: true });
    await api.listExpenses(id);
    await api.createExpense(id, { description: "d" });
    await api.getExpense(id);
    await api.listSettlements(id, { limit: 200 });
    await api.recordSettlement(id, { amountPaise: 1 });
    expect(calls.map((call) => `${call.options.method} ${call.url}`)).toEqual([
      `GET /groups/${id}`,
      `POST /groups/${id}/members`,
      `GET /groups/${id}/balances`,
      `GET /groups/${id}/suggested-payments`,
      `GET /groups/${id}/expenses?limit=200&includeVoided=true`,
      `GET /groups/${id}/expenses`,
      `POST /groups/${id}/expenses`,
      `GET /expenses/${id}`,
      `GET /groups/${id}/settlements?limit=200`,
      `POST /groups/${id}/settlements`,
    ]);
  });

  test("updateExpense puts the new content together with expectedVersion; voidExpense sends expectedVersion", async () => {
    const { fetchImpl, calls } = fakeFetch(200, { id });
    const api = createApiClient({ fetchImpl });
    await api.updateExpense(id, 3, { description: "d", totalPaise: 100 });
    await api.voidExpense(id, 4);
    expect(calls[0].url).toBe(`/expenses/${id}`);
    expect(calls[0].options.method).toBe("PUT");
    expect(JSON.parse(calls[0].options.body)).toEqual({ description: "d", totalPaise: 100, expectedVersion: 3 });
    expect(calls[1].url).toBe(`/expenses/${id}/void`);
    expect(JSON.parse(calls[1].options.body)).toEqual({ expectedVersion: 4 });
  });

  test("a base URL is put in front of every path", async () => {
    const { fetchImpl, calls } = fakeFetch(200, { groups: [] });
    await createApiClient({ baseUrl: "http://localhost:3000", fetchImpl }).listGroups();
    expect(calls[0].url).toBe("http://localhost:3000/groups");
  });

  test("ids and query values are encoded", async () => {
    const { fetchImpl, calls } = fakeFetch(200, { expenses: [] });
    await createApiClient({ fetchImpl }).listExpenses("a/b c", { limit: 1 });
    expect(calls[0].url).toBe("/groups/a%2Fb%20c/expenses?limit=1");
  });
});

describe("errors", () => {
  test("an error response becomes an ApiError with the API's status, code and message", async () => {
    const { fetchImpl } = fakeFetch(409, { error: { code: "conflict", message: "the expense is at version 2, but version 1 was expected" } });
    const error = await createApiClient({ fetchImpl }).voidExpense(id, 1).catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toBeInstanceOf(Error);
    expect(error.status).toBe(409);
    expect(error.code).toBe("conflict");
    expect(error.message).toBe("the expense is at version 2, but version 1 was expected");
  });

  test("an error answer that is not in the API's format still gives a readable error", async () => {
    for (const body of ["<html>Not here</html>", "", "null", "[]", '{"error":"text"}']) {
      const { fetchImpl } = fakeFetch(404, body);
      const error = await createApiClient({ fetchImpl }).getGroup(id).catch((caught) => caught);
      expect(error).toBeInstanceOf(ApiError);
      expect(error.status).toBe(404);
      expect(error.code).toBe("unknown_error");
      expect(error.message).toBe("The server answered with status 404.");
    }
  });

  test("a failure on the server's side (500 and up) gets a message a person can act on, whatever the body says", async () => {
    const bodies = [
      [500, { error: { code: "internal_error", message: "internal server error" } }, "internal_error"],
      [502, "<html>Bad Gateway</html>", "unknown_error"],
      [503, "", "unknown_error"],
      [504, { error: { code: "timeout", message: "upstream timed out" } }, "timeout"],
    ];
    for (const [status, body, code] of bodies) {
      const { fetchImpl } = fakeFetch(status, body);
      const error = await createApiClient({ fetchImpl }).listGroups().catch((caught) => caught);
      expect(error.status).toBe(status);
      expect(error.code).toBe(code);
      expect(error.message).toBe(SERVER_TROUBLE_MESSAGE);
    }
  });

  test("client mistakes (4xx) keep the API's own explanation", async () => {
    const { fetchImpl } = fakeFetch(400, { error: { code: "invalid_input", message: "total must be greater than zero" } });
    const error = await createApiClient({ fetchImpl }).listGroups().catch((caught) => caught);
    expect(error.message).toBe("total must be greater than zero");
  });

  test("when the server cannot be reached the error says so, with status 0", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const error = await createApiClient({ fetchImpl }).listGroups().catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(0);
    expect(error.code).toBe("network_error");
    expect(error.message).toMatch(/Could not reach the server/);
  });

  test("a success answer that is not JSON is a bad_response error", async () => {
    for (const body of ["<html></html>", ""]) {
      const { fetchImpl } = fakeFetch(200, body);
      const error = await createApiClient({ fetchImpl }).getGroup(id).catch((caught) => caught);
      expect(error.code).toBe("bad_response");
    }
  });
});

test("without a fetchImpl it uses the global fetch at the time of the call", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, text: async () => '{"groups":[]}' }));
  try {
    expect(await createApiClient().listGroups()).toEqual([]);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  } finally {
    globalThis.fetch = original;
  }
});
