// The group screen apart from expenses: balances, suggested payments, payment history, members.

import { describe, test, expect } from "vitest";
import { screen, fireEvent, waitFor, within } from "@testing-library/react";
import {
  ASHA, BELA, CHIRAG, GROUP_ID, SETTLEMENT_ID,
  group, settlement, apiError, makeGroupScreenApi, renderGroupScreen, user,
} from "./helpers.jsx";

describe("loading the screen", () => {
  test("asks for everything the screen shows, with the right arguments", async () => {
    const api = makeGroupScreenApi();
    renderGroupScreen(api);
    await screen.findByRole("heading", { name: "Goa trip" });

    expect(api.getGroup).toHaveBeenCalledWith(GROUP_ID);
    expect(api.getBalances).toHaveBeenCalledWith(GROUP_ID);
    expect(api.getSuggestedPayments).toHaveBeenCalledWith(GROUP_ID);
    expect(api.listExpenses).toHaveBeenCalledWith(GROUP_ID, { limit: 200, includeVoided: false });
    expect(api.listSettlements).toHaveBeenCalledWith(GROUP_ID, { limit: 200 });
  });

  test("shows Loading first, and a link back to all groups", async () => {
    renderGroupScreen(makeGroupScreenApi());
    expect(screen.getByRole("status").textContent).toBe("Loading…"); // first the login is checked, then the group is loaded
    expect((await screen.findByRole("link", { name: "← All groups" })).getAttribute("href")).toBe("#/");
    await screen.findByRole("heading", { name: "Goa trip" });
  });

  test("if any part fails the screen shows the error and can try again", async () => {
    const api = makeGroupScreenApi();
    api.getBalances.mockRejectedValueOnce(apiError(404, "not_found", "no group with id 111111111111111111111111"));
    renderGroupScreen(api);

    expect((await screen.findByRole("alert")).textContent).toMatch(/no group with id/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Goa trip" })).toBeTruthy();
  });
});

describe("moving between groups", () => {
  test("another group starts from a clean page: the old group's data is not shown while the new one loads", async () => {
    const OTHER_ID = "2".repeat(24);
    const api = makeGroupScreenApi();
    let finish;
    api.getGroup.mockImplementation((id) =>
      id === GROUP_ID ? Promise.resolve(group) : new Promise((resolve) => (finish = () => resolve({ ...group, id: OTHER_ID, name: "Other trip" })))
    );
    renderGroupScreen(api);
    await screen.findByRole("heading", { name: "Goa trip" });

    window.location.hash = `#/groups/${OTHER_ID}`;

    expect(await screen.findByRole("status")).toBeTruthy(); // Loading…
    expect(screen.queryByRole("heading", { name: "Goa trip" })).toBeNull();

    finish();
    expect(await screen.findByRole("heading", { name: "Other trip" })).toBeTruthy();
  });
});

describe("the heading", () => {
  test("says how many members the group has", async () => {
    renderGroupScreen(makeGroupScreenApi());
    expect(await screen.findByText("3 members")).toBeTruthy();
  });

  test("says \"1 member\" for a group of one", async () => {
    const api = makeGroupScreenApi({ balances: [{ memberId: ASHA, balancePaise: 0 }] });
    api.getGroup.mockResolvedValue({ ...group, members: [group.members[0]] });
    renderGroupScreen(api);
    expect(await screen.findByText("1 member")).toBeTruthy();
  });
});

describe("balances", () => {
  test("says who is owed, who owes and who is settled, in words", async () => {
    const api = makeGroupScreenApi({
      balances: [
        { memberId: ASHA, balancePaise: 6000 },
        { memberId: BELA, balancePaise: -3050 },
        { memberId: CHIRAG, balancePaise: 0 },
      ],
    });
    renderGroupScreen(api);

    const list = within(await screen.findByRole("list", { name: "Balances" }));
    const card = (name) => within(list.getByText(name).closest("li"));
    expect(card("Asha").getByText("is owed ₹60.00 by the group")).toBeTruthy();
    expect(card("Bela").getByText("owes the group ₹30.50")).toBeTruthy();
    expect(card("Chirag").getByText("is settled")).toBeTruthy();
  });

  test("each card is marked owed, owes or settled, which the stylesheet colours green, red or neutral", async () => {
    const api = makeGroupScreenApi({
      balances: [
        { memberId: ASHA, balancePaise: 6000 },
        { memberId: BELA, balancePaise: -3050 },
        { memberId: CHIRAG, balancePaise: 0 },
      ],
    });
    renderGroupScreen(api);

    const list = within(await screen.findByRole("list", { name: "Balances" }));
    expect(list.getByText("Asha").closest("li").className).toContain("owed");
    expect(list.getByText("Bela").closest("li").className).toContain("owes");
    expect(list.getByText("Chirag").closest("li").className).toContain("settled");
  });

  test("explains that a balance is a position with the whole group", async () => {
    renderGroupScreen(makeGroupScreenApi());
    expect(await screen.findByText(/position with the whole group/)).toBeTruthy();
  });

  test("each member's card also says what the suggested payments ask of them", async () => {
    const api = makeGroupScreenApi({
      payments: [
        { fromMemberId: BELA, toMemberId: ASHA, amountPaise: 3000 },
        { fromMemberId: CHIRAG, toMemberId: ASHA, amountPaise: 2000 },
      ],
    });
    renderGroupScreen(api);

    const list = within(await screen.findByRole("list", { name: "Balances" }));
    const card = (name) => within(list.getByText(name).closest("li"));
    expect(card("Bela").getByText("Pays Asha ₹30.00")).toBeTruthy();
    expect(card("Chirag").getByText("Pays Asha ₹20.00")).toBeTruthy();
    expect(card("Asha").getByText("Gets ₹30.00 from Bela")).toBeTruthy();
    expect(card("Asha").getByText("Gets ₹20.00 from Chirag")).toBeTruthy();
  });

  test("lists the suggested payments by name", async () => {
    const api = makeGroupScreenApi({
      payments: [
        { fromMemberId: BELA, toMemberId: ASHA, amountPaise: 3000 },
        { fromMemberId: CHIRAG, toMemberId: ASHA, amountPaise: 3000 },
      ],
    });
    renderGroupScreen(api);

    const list = within(await screen.findByRole("list", { name: "Suggested payments" }));
    expect(list.getByText(/Bela pays Asha ₹30\.00/)).toBeTruthy();
    expect(list.getByText(/Chirag pays Asha ₹30\.00/)).toBeTruthy();
  });

  test("says everyone is settled when there is nothing to pay", async () => {
    renderGroupScreen(makeGroupScreenApi());
    expect(await screen.findByText("Everyone is settled.")).toBeTruthy();
  });

  test("Record this payment records the settlement and loads the screen again", async () => {
    const payment = { fromMemberId: BELA, toMemberId: ASHA, amountPaise: 3000 };
    const api = makeGroupScreenApi({ payments: [payment] });
    api.recordSettlement.mockResolvedValue(settlement({ amountPaise: 3000 }));
    renderGroupScreen(api);

    fireEvent.click(await screen.findByRole("button", { name: "Record this payment" }));

    await waitFor(() => expect(api.recordSettlement).toHaveBeenCalledWith(GROUP_ID, payment));
    await waitFor(() => expect(api.getBalances).toHaveBeenCalledTimes(2));
  });

  test("a refused payment shows the API's message", async () => {
    const api = makeGroupScreenApi({ payments: [{ fromMemberId: BELA, toMemberId: ASHA, amountPaise: 3000 }] });
    api.recordSettlement.mockRejectedValue(apiError(400, "invalid_input", "amount must be greater than zero"));
    renderGroupScreen(api);

    fireEvent.click(await screen.findByRole("button", { name: "Record this payment" }));
    expect((await screen.findByRole("alert")).textContent).toBe("amount must be greater than zero");
    expect(api.getBalances).toHaveBeenCalledTimes(1);
  });
});

describe("payment history", () => {
  async function openWithOneSettlement() {
    const api = makeGroupScreenApi({ settlements: [settlement()] });
    renderGroupScreen(api);
    await screen.findByRole("list", { name: "Recorded payments" });
    return api;
  }

  // The form is closed until asked for, like the expense form.
  async function openTheForm(api) {
    renderGroupScreen(api);
    fireEvent.click(await screen.findByRole("button", { name: "Record a payment" }));
    return within(screen.getByRole("form", { name: "Record a payment" }));
  }

  test("lists recorded payments with their dates in the Indian style", async () => {
    await openWithOneSettlement();
    const row = within(screen.getByRole("list", { name: "Recorded payments" }));
    expect(row.getByText(/Bela paid Asha ₹25\.00/)).toBeTruthy();
    expect(row.getByText(/Oct 2026/)).toBeTruthy(); // e.g. "3 Oct 2026", not "10/3/2026"
  });

  test("says so when there are none", async () => {
    renderGroupScreen(makeGroupScreenApi());
    expect(await screen.findByText("No payments recorded yet.")).toBeTruthy();
  });

  test("the form is closed until asked for, and Cancel closes it again", async () => {
    renderGroupScreen(makeGroupScreenApi());
    await screen.findByRole("button", { name: "Record a payment" });
    expect(screen.queryByRole("form", { name: "Record a payment" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Record a payment" }));
    const form = within(screen.getByRole("form", { name: "Record a payment" }));
    fireEvent.click(form.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("form", { name: "Record a payment" })).toBeNull();
    expect(screen.getByRole("button", { name: "Record a payment" })).toBeTruthy();
  });

  test("the form sends the chosen people and the amount in paise, loads again and closes", async () => {
    const api = makeGroupScreenApi();
    api.recordSettlement.mockResolvedValue(settlement());
    const form = await openTheForm(api);

    fireEvent.change(form.getByLabelText("From"), { target: { value: CHIRAG } });
    fireEvent.change(form.getByLabelText("To"), { target: { value: ASHA } });
    fireEvent.change(form.getByLabelText("Amount paid (₹)"), { target: { value: "25.5" } });
    fireEvent.click(form.getByRole("button", { name: "Record payment" }));

    await waitFor(() =>
      expect(api.recordSettlement).toHaveBeenCalledWith(GROUP_ID, { fromMemberId: CHIRAG, toMemberId: ASHA, amountPaise: 2550 })
    );
    await waitFor(() => expect(api.listSettlements).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("form", { name: "Record a payment" })).toBeNull());
  });

  test("after a refused payment the button is usable again, the typed amount is kept and the form stays open", async () => {
    const api = makeGroupScreenApi();
    api.recordSettlement.mockRejectedValue(apiError(400, "invalid_input", "amount must be greater than zero"));
    const form = await openTheForm(api);

    fireEvent.change(form.getByLabelText("To"), { target: { value: CHIRAG } });
    fireEvent.change(form.getByLabelText("Amount paid (₹)"), { target: { value: "5" } });
    fireEvent.click(form.getByRole("button", { name: "Record payment" }));

    expect((await form.findByRole("alert")).textContent).toBe("amount must be greater than zero");
    expect(form.getByRole("button", { name: "Record payment" }).disabled).toBe(false);
    expect(form.getByLabelText("Amount paid (₹)").value).toBe("5");
  });

  test("the form's own checks stop obviously wrong input before any request", async () => {
    const api = makeGroupScreenApi();
    const form = await openTheForm(api);

    fireEvent.change(form.getByLabelText("To"), { target: { value: ASHA } }); // same as From
    fireEvent.change(form.getByLabelText("Amount paid (₹)"), { target: { value: "abc" } });
    fireEvent.click(form.getByRole("button", { name: "Record payment" }));

    const problems = await form.findByRole("alert");
    expect(problems.textContent).toContain("Choose two different people.");
    expect(problems.textContent).toContain("Enter an amount in rupees");
    expect(api.recordSettlement).not.toHaveBeenCalled();
  });

  test("voiding asks first, and only the confirmation calls the API", async () => {
    const api = await openWithOneSettlement();
    api.voidSettlement.mockResolvedValue(settlement({ voided: true }));
    const list = within(screen.getByRole("list", { name: "Recorded payments" }));

    fireEvent.click(list.getByRole("button", { name: "Void" }));
    expect(api.voidSettlement).not.toHaveBeenCalled();
    expect(list.getByText(/Sure\?/)).toBeTruthy();

    fireEvent.click(list.getByRole("button", { name: "Yes, void it" }));
    await waitFor(() => expect(api.voidSettlement).toHaveBeenCalledWith(SETTLEMENT_ID));
    await waitFor(() => expect(api.listSettlements).toHaveBeenCalledTimes(2));
  });

  test("answering No cancels the void", async () => {
    const api = await openWithOneSettlement();
    const list = within(screen.getByRole("list", { name: "Recorded payments" }));
    fireEvent.click(list.getByRole("button", { name: "Void" }));
    fireEvent.click(list.getByRole("button", { name: "No" }));

    expect(api.voidSettlement).not.toHaveBeenCalled();
    expect(list.getByRole("button", { name: "Void" })).toBeTruthy();
  });

  test("Void is styled as the dangerous action, and the primary action is styled as primary", async () => {
    await openWithOneSettlement();
    const list = within(screen.getByRole("list", { name: "Recorded payments" }));
    expect(list.getByRole("button", { name: "Void" }).className).toContain("danger");
    expect(screen.getByRole("button", { name: "Record a payment" }).className).toContain("primary");
  });

  test("a failed void shows the message", async () => {
    const api = await openWithOneSettlement();
    api.voidSettlement.mockRejectedValue(apiError(409, "conflict", "the settlement has already been voided"));
    const list = within(screen.getByRole("list", { name: "Recorded payments" }));
    fireEvent.click(list.getByRole("button", { name: "Void" }));
    fireEvent.click(list.getByRole("button", { name: "Yes, void it" }));

    expect((await screen.findByRole("alert")).textContent).toBe("the settlement has already been voided");
  });
});

describe("members", () => {
  test("shows the members and adds one: sends the typed name, clears the box and loads again", async () => {
    const api = makeGroupScreenApi();
    api.addMember.mockResolvedValue({ ...group, members: [...group.members, { id: "d".repeat(24), name: "Dina" }] });
    renderGroupScreen(api);
    const form = within(await screen.findByRole("form", { name: "Add a member" }));

    const chips = within(screen.getByRole("list", { name: "Members" }));
    expect(chips.getAllByRole("listitem")).toHaveLength(3);
    for (const name of ["Asha", "Bela", "Chirag"]) {
      expect(chips.getByText(name)).toBeTruthy();
    }

    const box = form.getByLabelText("New member");
    expect(form.getByRole("button", { name: "Add member" }).disabled).toBe(true);
    fireEvent.change(box, { target: { value: "Dina" } });
    fireEvent.click(form.getByRole("button", { name: "Add member" }));

    await waitFor(() => expect(api.addMember).toHaveBeenCalledWith(GROUP_ID, "Dina"));
    await waitFor(() => expect(api.getGroup).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(box.value).toBe(""));
  });

  test("a duplicate name shows the API's message and keeps what was typed", async () => {
    const api = makeGroupScreenApi();
    api.addMember.mockRejectedValue(apiError(409, "conflict", 'the group already has a member named "Asha"'));
    renderGroupScreen(api);
    const form = within(await screen.findByRole("form", { name: "Add a member" }));

    fireEvent.change(form.getByLabelText("New member"), { target: { value: "Asha" } });
    fireEvent.click(form.getByRole("button", { name: "Add member" }));

    expect((await screen.findByRole("alert")).textContent).toBe('the group already has a member named "Asha"');
    expect(form.getByLabelText("New member").value).toBe("Asha");
  });
});

describe("members and accounts", () => {
  const linkedGroup = {
    ...group,
    members: [
      { ...group.members[0], userId: user.id }, // Asha is the logged-in user
      { ...group.members[1], userId: "d".repeat(24) }, // Bela has an account, but is someone else
      { ...group.members[2], userId: null }, // Chirag is only a name
    ],
  };

  test("the logged-in user's own entry says (you); nobody else's does", async () => {
    const api = makeGroupScreenApi();
    api.getGroup.mockResolvedValue(linkedGroup);
    renderGroupScreen(api);

    const chips = within(await screen.findByRole("list", { name: "Members" }));
    const texts = chips.getAllByRole("listitem").map((item) => item.textContent.replace(/^[A-Z]/, "").trim());
    expect(texts).toEqual(["Asha (you)", "Bela", "Chirag"]);
  });

  test("a group whose members are not linked to anyone shows no (you)", async () => {
    renderGroupScreen(makeGroupScreenApi());
    const chips = within(await screen.findByRole("list", { name: "Members" }));
    expect(chips.queryByText(/\(you\)/)).toBeNull();
  });

  test("members can be added by name (the default) or by email, with an explanation of each", async () => {
    renderGroupScreen(makeGroupScreenApi());
    await screen.findByRole("form", { name: "Add a member" });
    expect(screen.getByRole("button", { name: "By name" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "By email" }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByText(/does not use the app/)).toBeTruthy();
    expect(screen.getByLabelText("New member").getAttribute("type")).toBe("text");

    fireEvent.click(screen.getByRole("button", { name: "By email" }));
    expect(screen.getByRole("button", { name: "By email" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByLabelText("Their email")).toBeTruthy();
    expect(screen.getByLabelText("Their email").getAttribute("type")).toBe("email"); // phone keyboards offer the @ key
    expect(screen.getByText(/has registered/)).toBeTruthy();
    expect(screen.queryByLabelText("New member")).toBeNull();
  });

  test("adding by email sends the address to the email route, clears the box and loads again", async () => {
    const api = makeGroupScreenApi();
    api.addMemberByEmail.mockResolvedValue(linkedGroup);
    renderGroupScreen(api);
    await screen.findByRole("form", { name: "Add a member" });
    fireEvent.click(screen.getByRole("button", { name: "By email" }));

    const box = screen.getByLabelText("Their email");
    fireEvent.change(box, { target: { value: "bela@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Add member" }));

    await waitFor(() => expect(api.addMemberByEmail).toHaveBeenCalledWith(GROUP_ID, "bela@example.com"));
    expect(api.addMember).not.toHaveBeenCalled();
    await waitFor(() => expect(api.getGroup).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(box.value).toBe(""));
  });

  test("an address nobody registered shows the server's message and keeps what was typed", async () => {
    const api = makeGroupScreenApi();
    api.addMemberByEmail.mockRejectedValue(apiError(404, "not_found", "nobody has registered with that email address; add the person by name instead"));
    renderGroupScreen(api);
    await screen.findByRole("form", { name: "Add a member" });
    fireEvent.click(screen.getByRole("button", { name: "By email" }));
    fireEvent.change(screen.getByLabelText("Their email"), { target: { value: "nobody@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Add member" }));

    expect((await screen.findByRole("alert")).textContent).toMatch(/nobody has registered/);
    expect(screen.getByLabelText("Their email").value).toBe("nobody@example.com");
  });

  test("switching how to add clears the box, and the button is disabled while the box is empty in either mode", async () => {
    renderGroupScreen(makeGroupScreenApi());
    await screen.findByRole("form", { name: "Add a member" });
    fireEvent.change(screen.getByLabelText("New member"), { target: { value: "Dina" } });
    fireEvent.click(screen.getByRole("button", { name: "By email" }));
    expect(screen.getByLabelText("Their email").value).toBe("");
    expect(screen.getByRole("button", { name: "Add member" }).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Their email"), { target: { value: "x@example.com" } });
    expect(screen.getByRole("button", { name: "Add member" }).disabled).toBe(false);
  });
});
