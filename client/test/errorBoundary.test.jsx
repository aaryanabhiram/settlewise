import { describe, test, expect, vi, afterEach } from "vitest";
import { screen } from "@testing-library/react";
import { makeGroupScreenApi, renderGroupScreen } from "./helpers.jsx";

describe("a failure while drawing a page", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("shows a message and a way back instead of an empty screen", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {}); // React reports the failure to the console
    const api = makeGroupScreenApi();
    api.getGroup.mockResolvedValue(undefined); // an answer nobody expected: the page cannot be drawn

    renderGroupScreen(api);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Something went wrong while showing this page/);
    expect(screen.getByRole("link", { name: "Go to your groups" }).getAttribute("href")).toBe("#/");
    expect(screen.getByRole("link", { name: "Settlewise" })).toBeTruthy(); // the header is still there
    expect(console.error).toHaveBeenCalled();
  });

  test("going to another page clears the failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const api = makeGroupScreenApi();
    api.getGroup.mockResolvedValue(undefined);
    api.listGroups.mockResolvedValue([]);
    renderGroupScreen(api);
    await screen.findByText(/Something went wrong/);

    window.location.hash = "#/";

    expect(await screen.findByText("No groups yet. Start one below.")).toBeTruthy();
    expect(screen.queryByText(/Something went wrong/)).toBeNull();
  });
});
