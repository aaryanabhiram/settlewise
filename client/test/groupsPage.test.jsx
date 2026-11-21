import { describe, test, expect } from "vitest";
import { screen, fireEvent, waitFor } from "@testing-library/react";
import { group, GROUP_ID, makeFakeApi, makeGroupScreenApi, renderApp, apiError } from "./helpers.jsx";

// An API that can also show the group screen, because creating a group opens it.
function makeApiThatCanOpenGroups() {
  const api = makeGroupScreenApi();
  api.listGroups.mockResolvedValue([]);
  return api;
}

describe("the list of groups", () => {
  test("shows Loading, then the groups as links with their members", async () => {
    const api = makeFakeApi();
    api.listGroups.mockResolvedValue([group]);
    renderApp(api);

    expect(screen.getByRole("status").textContent).toBe("Loading…");
    const link = await screen.findByRole("link", { name: "Goa trip" });
    expect(link.getAttribute("href")).toBe(`#/groups/${GROUP_ID}`);
    expect(screen.getByText("Asha, Bela, Chirag")).toBeTruthy();
  });

  test("each group card shows at most five member avatars", async () => {
    const api = makeFakeApi();
    const members = ["Asha", "Bela", "Chirag", "Dev", "Esha", "Farah", "Gita"].map((name, n) => ({ id: String(n).repeat(24), name }));
    api.listGroups.mockResolvedValue([{ ...group, members }]);
    renderApp(api);

    const card = (await screen.findByRole("link", { name: "Goa trip" })).closest("li");
    expect(card.querySelectorAll(".avatar")).toHaveLength(5);
    expect(screen.getByText("Asha, Bela, Chirag, Dev, Esha, Farah, Gita")).toBeTruthy(); // every name is still written out
  });

  test("says so when there are no groups yet", async () => {
    renderApp(makeFakeApi());
    expect(await screen.findByText("No groups yet. Start one below.")).toBeTruthy();
  });

  test("shows the error and a button that tries again", async () => {
    const api = makeFakeApi();
    api.listGroups.mockRejectedValueOnce(apiError(0, "network_error", "Could not reach the server."));
    api.listGroups.mockResolvedValueOnce([group]);
    renderApp(api);

    expect((await screen.findByRole("alert")).textContent).toBe("Could not reach the server.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("link", { name: "Goa trip" })).toBeTruthy();
    expect(api.listGroups).toHaveBeenCalledTimes(2);
  });

  test("the logo links back to the list", async () => {
    renderApp(makeFakeApi());
    const logo = await screen.findByRole("link", { name: "Settlewise" });
    expect(logo.getAttribute("href")).toBe("#/");
  });
});

describe("starting a group", () => {
  test("sends the name and the member names (split on lines and commas), then opens the new group", async () => {
    const api = makeApiThatCanOpenGroups();
    api.createGroup.mockResolvedValue(group);
    renderApp(api);
    await screen.findByText("No groups yet. Start one below.");

    fireEvent.change(screen.getByLabelText("Group name"), { target: { value: "Goa trip" } });
    fireEvent.change(screen.getByLabelText(/^Members/), { target: { value: "Asha, Bela\nChirag" } });
    fireEvent.click(screen.getByRole("button", { name: "Create group" }));

    await waitFor(() => expect(api.createGroup).toHaveBeenCalledWith("Goa trip", ["Asha", "Bela", "Chirag"]));
    await waitFor(() => expect(window.location.hash).toBe(`#/groups/${GROUP_ID}`));
    expect(await screen.findByRole("heading", { name: "Goa trip" })).toBeTruthy(); // the new group's screen
  });

  test("shows the API's message when the group is refused, and stays on the form", async () => {
    const api = makeFakeApi();
    api.createGroup.mockRejectedValue(apiError(400, "invalid_input", "a group needs a non-empty array of member names"));
    renderApp(api);
    await screen.findByText("No groups yet. Start one below.");

    fireEvent.change(screen.getByLabelText("Group name"), { target: { value: "Goa trip" } });
    fireEvent.click(screen.getByRole("button", { name: "Create group" }));

    expect((await screen.findByRole("alert")).textContent).toBe("a group needs a non-empty array of member names");
    expect(window.location.hash).toBe("");
    expect(api.createGroup).toHaveBeenCalledWith("Goa trip", []);
  });

  test("the button is disabled while the request is running", async () => {
    const api = makeApiThatCanOpenGroups();
    let finish;
    api.createGroup.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderApp(api);
    await screen.findByText("No groups yet. Start one below.");

    fireEvent.change(screen.getByLabelText("Group name"), { target: { value: "G" } });
    fireEvent.click(screen.getByRole("button", { name: "Create group" }));

    const busyButton = await screen.findByRole("button", { name: "Creating…" });
    expect(busyButton.disabled).toBe(true);
    finish(group);
    await waitFor(() => expect(window.location.hash).toBe(`#/groups/${GROUP_ID}`));
    expect(await screen.findByRole("heading", { name: "Goa trip" })).toBeTruthy(); // the new group's screen
  });
});

describe("addresses", () => {
  test("an address that is not a page shows a way back", async () => {
    renderApp(makeFakeApi(), "#/nowhere");
    expect(await screen.findByText(/That page does not exist/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to your groups." }).getAttribute("href")).toBe("#/");
  });

  test("changing the address changes the page", async () => {
    const api = makeFakeApi();
    api.listGroups.mockResolvedValue([group]);
    renderApp(api);
    await screen.findByRole("link", { name: "Goa trip" });

    window.location.hash = "#/nowhere";
    expect(await screen.findByText(/That page does not exist/)).toBeTruthy();
  });
});
