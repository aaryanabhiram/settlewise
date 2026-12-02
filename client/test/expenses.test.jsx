// Expenses on the group screen: listing, adding, editing (with the version check), voiding, history.

import { describe, test, expect } from "vitest";
import { screen, fireEvent, waitFor, within } from "@testing-library/react";
import { ASHA, BELA, CHIRAG, GROUP_ID, EXPENSE_ID, expense, apiError, makeGroupScreenApi, renderGroupScreen } from "./helpers.jsx";

async function openAddForm(api) {
  renderGroupScreen(api);
  fireEvent.click(await screen.findByRole("button", { name: "Add an expense" }));
  return within(screen.getByRole("form", { name: "Add expense" }));
}

function fill(form, description, amount) {
  fireEvent.change(form.getByLabelText("Description"), { target: { value: description } });
  fireEvent.change(form.getByLabelText("Amount (₹)"), { target: { value: amount } });
}

describe("the list", () => {
  test("the button that adds an expense is the page's main action", async () => {
    renderGroupScreen(makeGroupScreenApi());
    const button = await screen.findByRole("button", { name: "Add an expense" });
    expect(button.className).toContain("primary");
  });

  test("shows each expense with who paid, the amount, the shares and the version", async () => {
    renderGroupScreen(makeGroupScreenApi({ expenses: [expense()] }));
    const item = within((await screen.findByText("Dinner")).closest("li"));

    expect(item.getByText("Dinner")).toBeTruthy();
    expect(item.getByText("₹90.00")).toBeTruthy();
    expect(item.getByText(/Paid by Asha/)).toBeTruthy();
    expect(item.getByText(/Asha ₹30\.00, Bela ₹30\.00, Chirag ₹30\.00 · edited/)).toBeTruthy();
  });

  test("the version number is not shown; an expense that was never edited has no hint at all", async () => {
    renderGroupScreen(makeGroupScreenApi({ expenses: [expense({ version: 1 })] }));
    const item = within((await screen.findByText("Dinner")).closest("li"));

    expect(item.queryByText(/edited/)).toBeNull();
    expect(item.queryByText(/version/i)).toBeNull();
  });

  test("an expense edited more than once says how often", async () => {
    renderGroupScreen(makeGroupScreenApi({ expenses: [expense({ version: 4 })] }));
    const item = within((await screen.findByText("Dinner")).closest("li"));

    expect(item.getByText(/· edited 3 times/)).toBeTruthy();
  });

  test("a voided expense is not described as edited (voiding raises the version too)", async () => {
    const api = makeGroupScreenApi();
    api.listExpenses.mockImplementation(async (id, options) =>
      options.includeVoided ? [expense({ voided: true, voidedAt: "2026-10-04T10:00:00.000Z", version: 3 })] : []
    );
    renderGroupScreen(api);
    await screen.findByText("No expenses yet.");
    fireEvent.click(screen.getByLabelText("Show voided expenses"));

    const row = within((await screen.findByText("Dinner")).closest("li"));
    expect(row.getByText("voided")).toBeTruthy();
    expect(row.queryByText(/edited/)).toBeNull();
  });

  test("says so when there are none", async () => {
    renderGroupScreen(makeGroupScreenApi());
    expect(await screen.findByText("No expenses yet.")).toBeTruthy();
  });

  test("voided expenses are hidden until asked for, and then cannot be edited or voided", async () => {
    const api = makeGroupScreenApi();
    api.listExpenses.mockImplementation(async (id, options) =>
      options.includeVoided ? [expense({ voided: true, voidedAt: "2026-10-04T10:00:00.000Z", version: 3 })] : []
    );
    renderGroupScreen(api);
    await screen.findByText("No expenses yet.");

    fireEvent.click(screen.getByLabelText("Show voided expenses"));

    const row = (await screen.findByText("Dinner")).closest("li");
    expect(within(row).getByText("voided")).toBeTruthy();
    expect(within(row).queryByRole("button", { name: "Edit" })).toBeNull();
    expect(within(row).queryByRole("button", { name: "Void" })).toBeNull();
    expect(within(row).getByRole("button", { name: "History" })).toBeTruthy();
    expect(api.listExpenses).toHaveBeenLastCalledWith(GROUP_ID, { limit: 200, includeVoided: true });
  });
});

describe("adding an expense: equal split", () => {
  test("starts with the first member as payer and everyone sharing", async () => {
    const form = await openAddForm(makeGroupScreenApi());
    expect(form.getByLabelText("Paid by").value).toBe(ASHA);
    for (const name of ["Asha", "Bela", "Chirag"]) {
      expect(form.getByLabelText(name).checked).toBe(true);
    }
    expect(form.getByLabelText("Equally").checked).toBe(true);
  });

  test("shows the split before saving, with the odd paise going to the first people", async () => {
    const form = await openAddForm(makeGroupScreenApi());
    fill(form, "Dinner", "100");
    expect(form.getByText(/Each share: Asha ₹33\.34, Bela ₹33\.33, Chirag ₹33\.33/)).toBeTruthy();
  });

  test("sends the amount in paise and the shares, then loads the screen again", async () => {
    const api = makeGroupScreenApi();
    api.createExpense.mockResolvedValue(expense());
    const form = await openAddForm(api);

    fill(form, "  Dinner  ", "100");
    fireEvent.change(form.getByLabelText("Paid by"), { target: { value: BELA } });
    fireEvent.click(form.getByRole("button", { name: "Add expense" }));

    await waitFor(() =>
      expect(api.createExpense).toHaveBeenCalledWith(GROUP_ID, {
        description: "Dinner",
        payerId: BELA,
        totalPaise: 10000,
        shares: [
          { memberId: ASHA, amountPaise: 3334 },
          { memberId: BELA, amountPaise: 3333 },
          { memberId: CHIRAG, amountPaise: 3333 },
        ],
        category: "Other",
      })
    );
    await waitFor(() => expect(api.listExpenses).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("form", { name: "Add expense" })).toBeNull());
  });

  test("only the people ticked share the cost", async () => {
    const api = makeGroupScreenApi();
    api.createExpense.mockResolvedValue(expense());
    const form = await openAddForm(api);

    fill(form, "Taxi", "90");
    fireEvent.click(form.getByLabelText("Chirag"));
    fireEvent.click(form.getByRole("button", { name: "Add expense" }));

    await waitFor(() => expect(api.createExpense).toHaveBeenCalled());
    expect(api.createExpense.mock.calls[0][1].shares).toEqual([
      { memberId: ASHA, amountPaise: 4500 },
      { memberId: BELA, amountPaise: 4500 },
    ]);
  });

  test("wrong input is explained and nothing is sent", async () => {
    const api = makeGroupScreenApi();
    const form = await openAddForm(api);

    fireEvent.click(form.getByRole("button", { name: "Add expense" }));

    const problems = await form.findByRole("alert");
    expect(problems.textContent).toContain("Enter a description.");
    expect(problems.textContent).toContain("Enter an amount in rupees");
    expect(api.createExpense).not.toHaveBeenCalled();
  });

  test("a refusal from the API is shown and the form stays open with its input", async () => {
    const api = makeGroupScreenApi();
    api.createExpense.mockRejectedValue(apiError(400, "invalid_input", "payer is not a member of the group"));
    const form = await openAddForm(api);

    fill(form, "Dinner", "100");
    fireEvent.click(form.getByRole("button", { name: "Add expense" }));

    expect((await form.findByRole("alert")).textContent).toBe("payer is not a member of the group");
    expect(form.getByLabelText("Description").value).toBe("Dinner");
  });

  test("Cancel closes the form without sending anything", async () => {
    const api = makeGroupScreenApi();
    const form = await openAddForm(api);
    fireEvent.click(form.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("form", { name: "Add expense" })).toBeNull();
    expect(api.createExpense).not.toHaveBeenCalled();
  });
});

describe("adding an expense: exact amounts", () => {
  async function exactForm(api) {
    const form = await openAddForm(api);
    fill(form, "Hotel", "100");
    fireEvent.click(form.getByLabelText("By exact amounts"));
    return form;
  }

  test("shows how much of the total has been given out", async () => {
    const form = await exactForm(makeGroupScreenApi());
    expect(form.getByText("Given out: ₹0.00 of ₹100.00")).toBeTruthy();

    fireEvent.change(form.getByLabelText("Asha’s share (₹)"), { target: { value: "70" } });
    expect(form.getByText("Given out: ₹70.00 of ₹100.00")).toBeTruthy();
  });

  test("sends the typed shares when they add up to the total", async () => {
    const api = makeGroupScreenApi();
    api.createExpense.mockResolvedValue(expense());
    const form = await exactForm(api);

    fireEvent.change(form.getByLabelText("Asha’s share (₹)"), { target: { value: "70" } });
    fireEvent.change(form.getByLabelText("Bela’s share (₹)"), { target: { value: "30" } });
    fireEvent.change(form.getByLabelText("Chirag’s share (₹)"), { target: { value: "0" } });
    fireEvent.click(form.getByRole("button", { name: "Add expense" }));

    await waitFor(() => expect(api.createExpense).toHaveBeenCalled());
    expect(api.createExpense.mock.calls[0][1]).toEqual({
      description: "Hotel",
      payerId: ASHA,
      totalPaise: 10000,
      shares: [
        { memberId: ASHA, amountPaise: 7000 },
        { memberId: BELA, amountPaise: 3000 },
        { memberId: CHIRAG, amountPaise: 0 },
      ],
      category: "Other",
    });
  });

  test("says by how much the shares are off and sends nothing", async () => {
    const api = makeGroupScreenApi();
    const form = await exactForm(api);

    fireEvent.change(form.getByLabelText("Asha’s share (₹)"), { target: { value: "70" } });
    fireEvent.change(form.getByLabelText("Bela’s share (₹)"), { target: { value: "20" } });
    fireEvent.change(form.getByLabelText("Chirag’s share (₹)"), { target: { value: "9" } });
    fireEvent.click(form.getByRole("button", { name: "Add expense" }));

    expect((await form.findByRole("alert")).textContent).toBe("The shares add up to ₹99.00, but the amount is ₹100.00.");
    expect(api.createExpense).not.toHaveBeenCalled();
  });
});

describe("editing", () => {
  async function startEditing(api, stored = expense()) {
    renderGroupScreen(api);
    const row = (await screen.findByText(stored.description)).closest("li");
    fireEvent.click(within(row).getByRole("button", { name: "Edit" }));
    return within(screen.getByRole("form", { name: "Save changes" }));
  }

  test("opens with the stored values filled in", async () => {
    const form = await startEditing(makeGroupScreenApi({ expenses: [expense()] }));
    expect(form.getByLabelText("Description").value).toBe("Dinner");
    expect(form.getByLabelText("Amount (₹)").value).toBe("90.00");
    expect(form.getByLabelText("Paid by").value).toBe(ASHA);
    expect(form.getByLabelText("Equally").checked).toBe(true);
  });

  test("an unevenly split expense opens in exact mode with its shares", async () => {
    const uneven = expense({ shares: [{ memberId: ASHA, amountPaise: 7000 }, { memberId: BELA, amountPaise: 2000 }], totalPaise: 9000 });
    const form = await startEditing(makeGroupScreenApi({ expenses: [uneven] }), uneven);
    expect(form.getByLabelText("By exact amounts").checked).toBe(true);
    expect(form.getByLabelText("Asha’s share (₹)").value).toBe("70.00");
    expect(form.getByLabelText("Bela’s share (₹)").value).toBe("20.00");
    expect(form.queryByLabelText("Chirag’s share (₹)")).toBeNull();
  });

  test("saving sends the new content together with the version that was on screen", async () => {
    const api = makeGroupScreenApi({ expenses: [expense({ version: 4 })] });
    api.updateExpense.mockResolvedValue(expense({ version: 5 }));
    const form = await startEditing(api, expense());

    fill(form, "Dinner and taxi", "96");
    fireEvent.click(form.getByRole("button", { name: "Save changes" }));

    await waitFor(() =>
      expect(api.updateExpense).toHaveBeenCalledWith(EXPENSE_ID, 4, {
        description: "Dinner and taxi",
        payerId: ASHA,
        totalPaise: 9600,
        shares: [
          { memberId: ASHA, amountPaise: 3200 },
          { memberId: BELA, amountPaise: 3200 },
          { memberId: CHIRAG, amountPaise: 3200 },
        ],
        category: "Other",
      })
    );
    await waitFor(() => expect(api.listExpenses).toHaveBeenCalledTimes(2));
  });

  test("if somebody else changed the expense first, the message is shown and nothing is overwritten", async () => {
    const api = makeGroupScreenApi({ expenses: [expense()] });
    api.updateExpense.mockRejectedValue(apiError(409, "conflict", "the expense is at version 3, but version 2 was expected; reload it and try again"));
    const form = await startEditing(api);

    fill(form, "My edit", "50");
    fireEvent.click(form.getByRole("button", { name: "Save changes" }));

    expect((await form.findByRole("alert")).textContent).toBe("the expense is at version 3, but version 2 was expected; reload it and try again");
    expect(form.getByLabelText("Description").value).toBe("My edit"); // the user's typing is kept
    expect(form.getByRole("button", { name: "Save changes" }).disabled).toBe(false); // can be tried again
    expect(api.listExpenses).toHaveBeenCalledTimes(1);
  });

  test("after a conflict, 'Load the latest version' closes the form and loads the screen again", async () => {
    const api = makeGroupScreenApi({ expenses: [expense()] });
    api.updateExpense.mockRejectedValue(apiError(409, "conflict", "stale"));
    const form = await startEditing(api);
    fireEvent.click(form.getByRole("button", { name: "Save changes" }));

    fireEvent.click(await form.findByRole("button", { name: "Load the latest version" }));

    await waitFor(() => expect(api.listExpenses).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("form", { name: "Save changes" })).toBeNull();
  });

  test("other errors do not offer to reload", async () => {
    const api = makeGroupScreenApi({ expenses: [expense()] });
    api.updateExpense.mockRejectedValue(apiError(400, "invalid_input", "total must be greater than zero"));
    const form = await startEditing(api);
    fireEvent.click(form.getByRole("button", { name: "Save changes" }));

    await form.findByRole("alert");
    expect(form.queryByRole("button", { name: "Load the latest version" })).toBeNull();
  });

  test("Cancel leaves the expense as it was", async () => {
    const api = makeGroupScreenApi({ expenses: [expense()] });
    const form = await startEditing(api);
    fireEvent.click(form.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("form", { name: "Save changes" })).toBeNull();
    expect(screen.getByText("Dinner")).toBeTruthy();
    expect(api.updateExpense).not.toHaveBeenCalled();
  });
});

describe("voiding", () => {
  async function rowFor(api) {
    renderGroupScreen(api);
    return within((await screen.findByText("Dinner")).closest("li"));
  }

  test("asks first, then voids using the version on screen, then loads again", async () => {
    const api = makeGroupScreenApi({ expenses: [expense({ version: 6 })] });
    api.voidExpense.mockResolvedValue(expense({ voided: true, version: 7 }));
    const row = await rowFor(api);

    fireEvent.click(row.getByRole("button", { name: "Void" }));
    expect(api.voidExpense).not.toHaveBeenCalled();
    fireEvent.click(row.getByRole("button", { name: "Yes, void it" }));

    await waitFor(() => expect(api.voidExpense).toHaveBeenCalledWith(EXPENSE_ID, 6));
    await waitFor(() => expect(api.listExpenses).toHaveBeenCalledTimes(2));
  });

  test("a stale version is reported and the expense stays as it is", async () => {
    const api = makeGroupScreenApi({ expenses: [expense()] });
    api.voidExpense.mockRejectedValue(apiError(409, "conflict", "the expense has been voided and can no longer be changed"));
    const row = await rowFor(api);

    fireEvent.click(row.getByRole("button", { name: "Void" }));
    fireEvent.click(row.getByRole("button", { name: "Yes, void it" }));

    expect((await screen.findByRole("alert")).textContent).toBe("the expense has been voided and can no longer be changed");
    expect(api.listExpenses).toHaveBeenCalledTimes(1);
  });
});

describe("history", () => {
  test("loads the earlier versions when asked and lists them", async () => {
    const api = makeGroupScreenApi({ expenses: [expense({ version: 3 })] });
    api.getExpense.mockResolvedValue({
      ...expense({ version: 3 }),
      history: [
        { version: 1, description: "Dinner", payerId: ASHA, totalPaise: 8000, shares: [], replacedAt: "2026-10-02T12:00:00.000Z" },
        { version: 2, description: "Dinner out", payerId: BELA, totalPaise: 9000, shares: [], replacedAt: "2026-10-02T13:00:00.000Z" },
      ],
    });
    renderGroupScreen(api);
    const row = within((await screen.findByText("Dinner")).closest("li"));

    fireEvent.click(row.getByRole("button", { name: "History" }));

    const list = within(await screen.findByRole("list", { name: "Earlier versions" }));
    expect(list.getByText(/Version 1: Dinner, ₹80\.00, paid by Asha/)).toBeTruthy();
    expect(list.getByText(/Version 2: Dinner out, ₹90\.00, paid by Bela/)).toBeTruthy();
    expect(list.getAllByText(/replaced .*Oct 2026/)).toHaveLength(2); // written like "2 Oct 2026, 5:30 pm", not as a raw timestamp
    expect(api.getExpense).toHaveBeenCalledWith(EXPENSE_ID);

    fireEvent.click(row.getByRole("button", { name: "Hide history" }));
    expect(screen.queryByRole("list", { name: "Earlier versions" })).toBeNull();
  });

  test("an expense that was never changed says so", async () => {
    const api = makeGroupScreenApi({ expenses: [expense({ version: 1 })] });
    api.getExpense.mockResolvedValue({ ...expense({ version: 1 }), history: [] });
    renderGroupScreen(api);
    const row = within((await screen.findByText("Dinner")).closest("li"));

    fireEvent.click(row.getByRole("button", { name: "History" }));
    expect(await row.findByText("This expense has not been changed.")).toBeTruthy();
  });
});
