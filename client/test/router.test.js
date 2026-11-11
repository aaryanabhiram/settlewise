import { describe, test, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { parseHash, groupLink, HOME_LINK, useHashRoute } from "../src/router.js";

const id = "0123456789abcdef01234567";

describe("parseHash", () => {
  test("an empty address or #/ is the list of groups", () => {
    for (const hash of ["", "#", "#/"]) {
      expect(parseHash(hash)).toEqual({ name: "groups" });
    }
  });

  test("#/groups/<24 hex characters> is one group (either case)", () => {
    expect(parseHash(`#/groups/${id}`)).toEqual({ name: "group", groupId: id });
    expect(parseHash(`#/groups/${id.toUpperCase()}`)).toEqual({ name: "group", groupId: id.toUpperCase() });
  });

  test("anything else is not found", () => {
    for (const hash of ["#/nope", "#/groups", "#/groups/", "#/groups/abc", `#/groups/${id}/`, `#/groups/${id}x`, `#/groups/${id}/expenses`, "#/groups/zzzzzzzzzzzzzzzzzzzzzzzz"]) {
      expect(parseHash(hash)).toEqual({ name: "not-found" });
    }
  });

  test("links built by groupLink are understood by parseHash", () => {
    expect(parseHash(groupLink(id))).toEqual({ name: "group", groupId: id });
    expect(parseHash(HOME_LINK)).toEqual({ name: "groups" });
  });
});

describe("useHashRoute", () => {
  test("stops listening for address changes when its component goes away", () => {
    const added = vi.spyOn(window, "addEventListener");
    const removed = vi.spyOn(window, "removeEventListener");
    try {
      const { unmount } = renderHook(() => useHashRoute());
      const listener = added.mock.calls.find(([type]) => type === "hashchange")[1];
      expect(removed).not.toHaveBeenCalledWith("hashchange", listener);

      unmount();
      expect(removed).toHaveBeenCalledWith("hashchange", listener);
    } finally {
      added.mockRestore();
      removed.mockRestore();
    }
  });
});
