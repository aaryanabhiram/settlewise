// The only place that knows the API's URLs. Plain JavaScript with no React in it,
// so it can also be used (and tested) outside the browser.
//
//   const api = createApiClient();            // same-origin requests (the normal case)
//   const groups = await api.listGroups();    // -> array of groups
//
// Every method returns the useful part of the response (an object or an array) and
// throws an ApiError when the request fails.

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = "ApiError";
    this.status = status; // HTTP status, or 0 when the server could not be reached
    this.code = code; // the API's error code, or "network_error" / "bad_response" / "unknown_error"
  }
}

export const SERVER_TROUBLE_MESSAGE = "The server is having trouble right now. Wait a moment and try again.";

function queryString(values) {
  const parts = [];
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined) {
      parts.push(`${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`);
    }
  }
  return parts.length === 0 ? "" : `?${parts.join("&")}`;
}

// baseUrl: prefix for every path ("" for same-origin). fetchImpl: for tests; defaults to fetch.
export function createApiClient({ baseUrl = "", fetchImpl } = {}) {
  async function request(method, path, body) {
    const send = fetchImpl ?? globalThis.fetch;
    const options = { method };
    if (body !== undefined) {
      options.headers = { "Content-Type": "application/json" };
      options.body = JSON.stringify(body);
    }

    let response;
    try {
      response = await send(baseUrl + path, options);
    } catch {
      throw new ApiError(0, "network_error", "Could not reach the server. Check that it is running and try again.");
    }

    const text = await response.text();
    let data = null;
    try {
      data = text === "" ? null : JSON.parse(text);
    } catch {
      data = null; // not JSON; handled below
    }

    if (!response.ok) {
      const problem = data !== null && typeof data === "object" ? data.error : undefined;
      const code = problem && typeof problem.code === "string" ? problem.code : "unknown_error";
      if (response.status >= 500) {
        // The server (or a gateway in front of it) is failing. Its own words ("internal server
        // error", "Bad Gateway") mean little to a user, so say something they can act on.
        throw new ApiError(response.status, code, SERVER_TROUBLE_MESSAGE);
      }
      throw new ApiError(
        response.status,
        code,
        problem && typeof problem.message === "string" ? problem.message : `The server answered with status ${response.status}.`
      );
    }
    if (data === null) {
      throw new ApiError(response.status, "bad_response", "The server's answer could not be read.");
    }
    return data;
  }

  const idPart = (id) => encodeURIComponent(id);

  return {
    // ----- accounts -----
    // Registering also logs in. The login itself is the cookie the server sets; the browser keeps
    // it and sends it back, so no method here deals with it.
    async register({ email, displayName, password }) {
      return (await request("POST", "/auth/register", { email, displayName, password })).user;
    },
    async login(email, password) {
      return (await request("POST", "/auth/login", { email, password })).user;
    },
    async logout() {
      await request("POST", "/auth/logout");
    },
    // The logged-in user; throws an ApiError with status 401 when nobody is logged in.
    async getMe() {
      return (await request("GET", "/auth/me")).user;
    },

    // ----- groups and members -----
    async listGroups(limit) {
      return (await request("GET", `/groups${queryString({ limit })}`)).groups;
    },
    createGroup(name, memberNames) {
      return request("POST", "/groups", { name, memberNames });
    },
    getGroup(groupId) {
      return request("GET", `/groups/${idPart(groupId)}`);
    },
    // Someone without an account, added by name.
    addMember(groupId, name) {
      return request("POST", `/groups/${idPart(groupId)}/members`, { name });
    },
    // Someone who has registered, added by email address; the group then appears in their list.
    addMemberByEmail(groupId, email) {
      return request("POST", `/groups/${idPart(groupId)}/members`, { email });
    },
    // The logged-in user leaves the group (needs a balance of zero); they can still read it.
    leaveGroup(groupId) {
      return request("POST", `/groups/${idPart(groupId)}/leave`);
    },
    // The group's leader removes another member (needs that member's balance to be zero).
    removeMember(groupId, memberId) {
      return request("POST", `/groups/${idPart(groupId)}/members/${idPart(memberId)}/remove`);
    },
    // The group's leader brings back a member who left or was removed.
    addBackMember(groupId, memberId) {
      return request("POST", `/groups/${idPart(groupId)}/members/${idPart(memberId)}/add-back`);
    },
    // Someone who left takes the group off their own list; the others keep it.
    hideGroup(groupId) {
      return request("POST", `/groups/${idPart(groupId)}/hide`);
    },
    // The group's leader deletes the group, with its expenses and payments, for everybody.
    deleteGroup(groupId) {
      return request("DELETE", `/groups/${idPart(groupId)}`);
    },

    // ----- suggestions for the expense form (see docs/suggestions.md) -----
    // A category for an expense description: { category, source } with source "model" or "fallback".
    suggestCategory(groupId, description) {
      return request("POST", `/groups/${idPart(groupId)}/suggestions/category`, { description });
    },
    // A draft expense for a sentence like "dinner 900 with Bela": nothing is saved; the answer
    // fills the expense form, which the person then checks.
    draftExpense(groupId, text) {
      return request("POST", `/groups/${idPart(groupId)}/suggestions/draft`, { text });
    },

    // ----- balances -----
    async getBalances(groupId) {
      return (await request("GET", `/groups/${idPart(groupId)}/balances`)).balances;
    },
    async getSuggestedPayments(groupId) {
      return (await request("GET", `/groups/${idPart(groupId)}/suggested-payments`)).payments;
    },

    // ----- expenses -----
    async listExpenses(groupId, { limit, includeVoided } = {}) {
      return (await request("GET", `/groups/${idPart(groupId)}/expenses${queryString({ limit, includeVoided })}`)).expenses;
    },
    createExpense(groupId, expense) {
      return request("POST", `/groups/${idPart(groupId)}/expenses`, expense);
    },
    getExpense(expenseId) {
      return request("GET", `/expenses/${idPart(expenseId)}`);
    },
    // `expense` holds the new content; expectedVersion is the version the user was looking at.
    updateExpense(expenseId, expectedVersion, expense) {
      return request("PUT", `/expenses/${idPart(expenseId)}`, { ...expense, expectedVersion });
    },
    voidExpense(expenseId, expectedVersion) {
      return request("POST", `/expenses/${idPart(expenseId)}/void`, { expectedVersion });
    },

    // ----- settlements -----
    async listSettlements(groupId, { limit, includeVoided } = {}) {
      return (await request("GET", `/groups/${idPart(groupId)}/settlements${queryString({ limit, includeVoided })}`)).settlements;
    },
    recordSettlement(groupId, settlement) {
      return request("POST", `/groups/${idPart(groupId)}/settlements`, settlement);
    },
    voidSettlement(settlementId) {
      return request("POST", `/settlements/${idPart(settlementId)}/void`);
    },
  };
}
