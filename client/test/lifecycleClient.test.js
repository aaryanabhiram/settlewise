// The API client's methods for leaving, removing, adding back, taking a group off the list and deleting.

import { describe, test, expect, vi } from "vitest";
import { createApiClient } from "../src/api/client.js";

// A stand-in for fetch that records the request and answers with a prepared response.
function fakeFetch(status, body) {
  const calls = [];
  const fetchImpl = vi.fn(async (url, options) => {
    calls.push({ url, options });
    return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) };
  });
  return { fetchImpl, calls };
}

const groupId = "0123456789abcdef01234567";
const memberId = "76543210fedcba9876543210";

describe("group lifecycle requests", () => {
  test("leaveGroup: POST /groups/:id/leave with no body; returns the group", async () => {
    const answer = { id: groupId, members: [] };
    const { fetchImpl, calls } = fakeFetch(200, answer);
    expect(await createApiClient({ fetchImpl }).leaveGroup(groupId)).toEqual(answer);
    expect(calls[0]).toEqual({ url: `/groups/${groupId}/leave`, options: { method: "POST" } });
  });

  test("removeMember: POST /groups/:id/members/:memberId/remove with no body; returns the group", async () => {
    const answer = { id: groupId, members: [] };
    const { fetchImpl, calls } = fakeFetch(200, answer);
    expect(await createApiClient({ fetchImpl }).removeMember(groupId, memberId)).toEqual(answer);
    expect(calls[0]).toEqual({ url: `/groups/${groupId}/members/${memberId}/remove`, options: { method: "POST" } });
  });

  test("addBackMember: POST /groups/:id/members/:memberId/add-back with no body; returns the group", async () => {
    const answer = { id: groupId, members: [] };
    const { fetchImpl, calls } = fakeFetch(200, answer);
    expect(await createApiClient({ fetchImpl }).addBackMember(groupId, memberId)).toEqual(answer);
    expect(calls[0]).toEqual({ url: `/groups/${groupId}/members/${memberId}/add-back`, options: { method: "POST" } });
  });

  test("hideGroup: POST /groups/:id/hide with no body", async () => {
    const { fetchImpl, calls } = fakeFetch(200, { hidden: true });
    expect(await createApiClient({ fetchImpl }).hideGroup(groupId)).toEqual({ hidden: true });
    expect(calls[0]).toEqual({ url: `/groups/${groupId}/hide`, options: { method: "POST" } });
  });

  test("deleteGroup: DELETE /groups/:id with no body", async () => {
    const { fetchImpl, calls } = fakeFetch(200, { deleted: true });
    expect(await createApiClient({ fetchImpl }).deleteGroup(groupId)).toEqual({ deleted: true });
    expect(calls[0]).toEqual({ url: `/groups/${groupId}`, options: { method: "DELETE" } });
  });

  test("ids are encoded in the path", async () => {
    const { fetchImpl, calls } = fakeFetch(200, {});
    const api = createApiClient({ fetchImpl });
    await api.removeMember("a/b", "c d");
    expect(calls[0].url).toBe("/groups/a%2Fb/members/c%20d/remove");
  });

  test("a refusal becomes an ApiError with the server's message", async () => {
    const { fetchImpl } = fakeFetch(409, { error: { code: "conflict", message: "Bela is not settled up (owes ₹45.00); record the payments first" } });
    await expect(createApiClient({ fetchImpl }).leaveGroup(groupId)).rejects.toMatchObject({
      status: 409,
      code: "conflict",
      message: "Bela is not settled up (owes ₹45.00); record the payments first",
    });
  });
});
