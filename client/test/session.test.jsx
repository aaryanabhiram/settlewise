// The login screen and what the app does about being logged in or out.

import { describe, test, expect } from "vitest";
import { screen, fireEvent, waitFor, within } from "@testing-library/react";
import { group, GROUP_ID, user, apiError, makeFakeApi, makeGroupScreenApi, renderApp } from "./helpers.jsx";

const NOT_LOGGED_IN = () => apiError(401, "unauthenticated", "not logged in");

// An API where nobody is logged in yet.
function makeLoggedOutApi() {
  const api = makeFakeApi();
  api.getMe.mockRejectedValue(NOT_LOGGED_IN());
  return api;
}

function typeInto(label, value) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe("when nobody is logged in", () => {
  test("the login screen is shown and no group data is asked for", async () => {
    const api = makeLoggedOutApi();
    renderApp(api);

    expect(await screen.findByRole("heading", { name: "Log in" })).toBeTruthy();
    expect(screen.getByRole("form", { name: "Log in" })).toBeTruthy();
    expect(api.listGroups).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Log out" })).toBeNull();
  });

  test("the login screen is shown for every address, including a group's address", async () => {
    const api = makeLoggedOutApi();
    renderApp(api, `#/groups/${GROUP_ID}`);
    expect(await screen.findByRole("heading", { name: "Log in" })).toBeTruthy();
    expect(api.getGroup).not.toHaveBeenCalled();
  });

  test("while the login is being checked the app says Loading", async () => {
    renderApp(makeFakeApi());
    expect(screen.getByRole("status").textContent).toBe("Loading…");
    await screen.findByRole("heading", { name: "Your groups" });
  });

  test("if the server cannot be asked, an error and a Try again button are shown (not the login screen)", async () => {
    const api = makeFakeApi();
    api.getMe.mockRejectedValueOnce(apiError(0, "network_error", "Could not reach the server."));
    renderApp(api);

    expect((await screen.findByRole("alert")).textContent).toBe("Could not reach the server.");
    expect(screen.queryByRole("heading", { name: "Log in" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Your groups" })).toBeTruthy();
    expect(api.getMe).toHaveBeenCalledTimes(2);
  });
});

describe("logging in", () => {
  test("sends the typed address and password, then shows the groups and the user's name", async () => {
    const api = makeLoggedOutApi();
    api.login.mockResolvedValue(user);
    api.listGroups.mockResolvedValue([group]);
    renderApp(api);
    await screen.findByRole("heading", { name: "Log in" });

    typeInto("Email", "asha@example.com");
    typeInto("Password", "correct horse battery");
    fireEvent.click(screen.getByRole("button", { name: "Log in" }));

    await waitFor(() => expect(api.login).toHaveBeenCalledWith("asha@example.com", "correct horse battery"));
    expect(await screen.findByRole("link", { name: "Goa trip" })).toBeTruthy();
    expect(screen.getByText("Asha")).toBeTruthy(); // the name in the header
    expect(screen.getByRole("button", { name: "Log out" })).toBeTruthy();
  });

  test("the password field hides what is typed and tells the browser it is a current password", async () => {
    renderApp(makeLoggedOutApi());
    await screen.findByRole("heading", { name: "Log in" });
    const field = screen.getByLabelText("Password");
    expect(field.getAttribute("type")).toBe("password");
    expect(field.getAttribute("autocomplete")).toBe("current-password");
  });

  test("a refused login shows the server's message and stays on the form with the address kept", async () => {
    const api = makeLoggedOutApi();
    api.login.mockRejectedValue(apiError(401, "unauthenticated", "email or password is incorrect"));
    renderApp(api);
    await screen.findByRole("heading", { name: "Log in" });

    typeInto("Email", "asha@example.com");
    typeInto("Password", "wrong password");
    fireEvent.click(screen.getByRole("button", { name: "Log in" }));

    expect((await screen.findByRole("alert")).textContent).toBe("email or password is incorrect");
    expect(screen.getByRole("heading", { name: "Log in" })).toBeTruthy();
    expect(screen.getByLabelText("Email").value).toBe("asha@example.com");
  });

  test("too many attempts: the server's message is shown", async () => {
    const api = makeLoggedOutApi();
    api.login.mockRejectedValue(apiError(429, "rate_limited", "too many failed attempts; wait a while and try again"));
    renderApp(api);
    await screen.findByRole("heading", { name: "Log in" });
    typeInto("Email", "asha@example.com");
    typeInto("Password", "whatever");
    fireEvent.click(screen.getByRole("button", { name: "Log in" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/too many failed attempts/);
  });

  test("the form's own checks stop an empty or malformed form before anything is sent", async () => {
    const api = makeLoggedOutApi();
    renderApp(api);
    await screen.findByRole("heading", { name: "Log in" });

    fireEvent.click(screen.getByRole("button", { name: "Log in" }));
    const problems = await screen.findByRole("alert");
    expect(problems.textContent).toContain("Enter an email address like name@example.com.");
    expect(problems.textContent).toContain("Enter your password.");
    expect(api.login).not.toHaveBeenCalled();
  });

  test("the button is disabled while the request is running", async () => {
    const api = makeLoggedOutApi();
    let finish;
    api.login.mockReturnValue(new Promise((resolve) => (finish = () => resolve(user))));
    renderApp(api);
    await screen.findByRole("heading", { name: "Log in" });
    typeInto("Email", "asha@example.com");
    typeInto("Password", "correct horse battery");
    fireEvent.click(screen.getByRole("button", { name: "Log in" }));

    const button = await screen.findByRole("button", { name: "Please wait…" });
    expect(button.disabled).toBe(true);
    finish();
    await screen.findByRole("heading", { name: "Your groups" });
  });
});

describe("creating an account", () => {
  async function openRegistration(api) {
    renderApp(api);
    await screen.findByRole("heading", { name: "Log in" });
    fireEvent.click(screen.getByRole("button", { name: "Create an account instead" }));
    return screen.findByRole("heading", { name: "Create your account" });
  }

  test("the form switches to registration (with a name field and a new-password hint) and back", async () => {
    const api = makeLoggedOutApi();
    await openRegistration(api);
    expect(screen.getByLabelText("Your name")).toBeTruthy();
    expect(screen.getByLabelText("Password").getAttribute("autocomplete")).toBe("new-password");
    expect(screen.getByText(/At least 10 characters/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "I already have an account" }));
    expect(await screen.findByRole("heading", { name: "Log in" })).toBeTruthy();
    expect(screen.queryByLabelText("Your name")).toBeNull();
  });

  test("sends the address, name and password, and logs the new user in", async () => {
    const api = makeLoggedOutApi();
    api.register.mockResolvedValue(user);
    await openRegistration(api);

    typeInto("Email", "asha@example.com");
    typeInto("Your name", "Asha");
    typeInto("Password", "correct horse battery");
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() => expect(api.register).toHaveBeenCalledWith({ email: "asha@example.com", displayName: "Asha", password: "correct horse battery" }));
    expect(await screen.findByRole("heading", { name: "Your groups" })).toBeTruthy();
    expect(api.login).not.toHaveBeenCalled();
  });

  test("the form's own checks list every problem and send nothing", async () => {
    const api = makeLoggedOutApi();
    await openRegistration(api);
    typeInto("Email", "nonsense");
    typeInto("Password", "short");
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));

    const problems = await screen.findByRole("alert");
    expect(problems.textContent).toContain("Enter an email address");
    expect(problems.textContent).toContain("Enter the name others will see.");
    expect(problems.textContent).toContain("at least 10 characters");
    expect(api.register).not.toHaveBeenCalled();
  });

  test("an address that already has an account: the server's message is shown", async () => {
    const api = makeLoggedOutApi();
    api.register.mockRejectedValue(apiError(409, "conflict", "an account with this email address already exists"));
    await openRegistration(api);
    typeInto("Email", "asha@example.com");
    typeInto("Your name", "Asha");
    typeInto("Password", "correct horse battery");
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect((await screen.findByRole("alert")).textContent).toBe("an account with this email address already exists");
  });

  test("switching between the forms clears the problems that were shown", async () => {
    const api = makeLoggedOutApi();
    await openRegistration(api);
    fireEvent.click(screen.getByRole("button", { name: "Create account" })); // empty: problems appear
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "I already have an account" }));
    await screen.findByRole("heading", { name: "Log in" });
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("being logged in", () => {
  test("the header shows the user's name and a Log out button", async () => {
    renderApp(makeFakeApi());
    const header = within(await screen.findByRole("banner"));
    expect(await header.findByText("Asha")).toBeTruthy();
    expect(header.getByRole("button", { name: "Log out" })).toBeTruthy();
  });

  test("Log out asks the server, then shows the login screen and goes back to the list of groups", async () => {
    const api = makeGroupScreenApi();
    renderApp(api, `#/groups/${GROUP_ID}`);
    await screen.findByRole("heading", { name: "Goa trip" });
    fireEvent.click(screen.getByRole("button", { name: "Log out" }));

    await waitFor(() => expect(api.logout).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole("heading", { name: "Log in" })).toBeTruthy();
    expect(window.location.hash).toBe("#/");
    expect(screen.queryByRole("button", { name: "Log out" })).toBeNull();
  });

  test("if logging out fails, the error is shown and the user stays logged in", async () => {
    const api = makeFakeApi();
    api.logout.mockRejectedValue(apiError(0, "network_error", "Could not reach the server."));
    renderApp(api);
    fireEvent.click(await screen.findByRole("button", { name: "Log out" }));

    expect((await screen.findByRole("alert")).textContent).toBe("Could not reach the server.");
    expect(screen.getByRole("button", { name: "Log out" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Log in" })).toBeNull();
  });

  test("if the server says the login has ended while a page is loading, the login screen appears", async () => {
    const api = makeFakeApi();
    api.listGroups.mockRejectedValue(apiError(401, "unauthenticated", "log in to use this"));
    renderApp(api);
    expect(await screen.findByRole("heading", { name: "Log in" })).toBeTruthy();
  });

  test("if it ends while the user is doing something, the login screen appears too", async () => {
    const api = makeGroupScreenApi();
    api.recordSettlement.mockRejectedValue(apiError(401, "unauthenticated", "log in to use this"));
    api.getSuggestedPayments.mockResolvedValue([{ fromMemberId: "b".repeat(24), toMemberId: "a".repeat(24), amountPaise: 3000 }]);
    renderApp(api, `#/groups/${GROUP_ID}`);

    fireEvent.click(await screen.findByRole("button", { name: "Record this payment" }));
    expect(await screen.findByRole("heading", { name: "Log in" })).toBeTruthy();
  });

  test("after logging in again the user can use the app again", async () => {
    const api = makeFakeApi();
    api.listGroups.mockRejectedValueOnce(apiError(401, "unauthenticated", "log in to use this")).mockResolvedValue([group]);
    api.login.mockResolvedValue(user);
    renderApp(api);
    await screen.findByRole("heading", { name: "Log in" });

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "asha@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "correct horse battery" } });
    fireEvent.click(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByRole("link", { name: "Goa trip" })).toBeTruthy();
  });
});
