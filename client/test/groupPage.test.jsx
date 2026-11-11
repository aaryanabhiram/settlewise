// The group screen apart from expenses: balances, suggested payments, payments made, members.

import { describe, test, expect } from "vitest";
import { screen, fireEvent, waitFor, within } from "@testing-library/react";
import {
  ASHA, BELA, CHIRAG, GROUP_ID, SETTLEMENT_ID,
  group, settlement, apiError, makeGroupScreenApi, renderGroupScreen,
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
    expect(screen.getByRole("status").textContent).toBe("Loading…");
    expect(screen.getByRole("link", { name: "← All groups" }).getAttribute("href")).toBe("#/");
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
    expect(list.getByText("Asha is owed ₹60.00")).toBeTruthy();
    expect(list.getByText("Bela owes ₹30.50")).toBeTruthy();
    expect(list.getByText("Chirag is settled")).toBeTruthy();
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

describe("payments made", () => {
  async function openWithOneSettlement() {
    const api = makeGroupScreenApi({ settlements: [settlement()] });
    renderGroupScreen(api);
    await screen.findByRole("list", { name: "Recorded payments" });
    return api;
  }

  test("lists recorded payments", async () => {
    await openWithOneSettlement();
    expect(within(screen.getByRole("list", { name: "Recorded payments" })).getByText(/Bela paid Asha ₹25\.00/)).toBeTruthy();
  });

  test("says so when there are none", async () => {
    renderGroupScreen(makeGroupScreenApi());
    expect(await screen.findByText("No payments recorded yet.")).toBeTruthy();
  });

  test("the form sends the chosen people and the amount in paise, then loads again", async () => {
    const api = makeGroupScreenApi();
    api.recordSettlement.mockResolvedValue(settlement());
    renderGroupScreen(api);
    const form = within(await screen.findByRole("form", { name: "Record a payment" }));

    fireEvent.change(form.getByLabelText("From"), { target: { value: CHIRAG } });
    fireEvent.change(form.getByLabelText("To"), { target: { value: ASHA } });
    fireEvent.change(form.getByLabelText("Amount paid (₹)"), { target: { value: "25.5" } });
    fireEvent.click(form.getByRole("button", { name: "Record payment" }));

    await waitFor(() =>
      expect(api.recordSettlement).toHaveBeenCalledWith(GROUP_ID, { fromMemberId: CHIRAG, toMemberId: ASHA, amountPaise: 2550 })
    );
    await waitFor(() => expect(api.listSettlements).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(form.getByLabelText("Amount paid (₹)").value).toBe("")); // ready for the next payment
  });

  test("after a refused payment the button is usable again and the typed amount is kept", async () => {
    const api = makeGroupScreenApi();
    api.recordSettlement.mockRejectedValue(apiError(400, "invalid_input", "amount must be greater than zero"));
    renderGroupScreen(api);
    const form = within(await screen.findByRole("form", { name: "Record a payment" }));

    fireEvent.change(form.getByLabelText("To"), { target: { value: CHIRAG } });
    fireEvent.change(form.getByLabelText("Amount paid (₹)"), { target: { value: "5" } });
    fireEvent.click(form.getByRole("button", { name: "Record payment" }));

    expect((await form.findByRole("alert")).textContent).toBe("amount must be greater than zero");
    expect(form.getByRole("button", { name: "Record payment" }).disabled).toBe(false);
    expect(form.getByLabelText("Amount paid (₹)").value).toBe("5");
  });

  test("the form's own checks stop obviously wrong input before any request", async () => {
    const api = makeGroupScreenApi();
    renderGroupScreen(api);
    const form = within(await screen.findByRole("form", { name: "Record a payment" }));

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
