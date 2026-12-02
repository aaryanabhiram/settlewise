// Quick add (a sentence becomes a draft in the expense form) and the category suggestion in the
// form. The API is a stand-in; what is checked is what the screen asks for and shows.

import { describe, test, expect } from "vitest";
import { screen, fireEvent, waitFor, within } from "@testing-library/react";
import {
  ASHA, BELA, CHIRAG, GROUP_ID, EXPENSE_ID,
  group, expense, apiError, makeGroupScreenApi, renderGroupScreen,
} from "./helpers.jsx";
import { CATEGORIES } from "../../src/categories.js";

function draftFor(changes = {}) {
  return {
    description: "Dinner",
    amountText: "900",
    payerId: BELA,
    participantIds: [ASHA, BELA],
    category: "Food",
    notes: [],
    source: "model",
    ...changes,
  };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function openGroup(api) {
  renderGroupScreen(api);
  await screen.findByRole("heading", { name: "Goa trip" });
}

function quickAdd() {
  return within(screen.getByRole("form", { name: "Quick add" }));
}

function typeSentence(text) {
  fireEvent.change(quickAdd().getByLabelText("Describe an expense in a sentence"), { target: { value: text } });
}

function expenseForm() {
  return within(screen.getByRole("form", { name: "Add expense" }));
}

// ---------- Quick add ----------

describe("Quick add", () => {
  test("is offered above the expenses, with a button that waits for a sentence", async () => {
    await openGroup(makeGroupScreenApi());
    const form = quickAdd();
    expect(form.getByLabelText("Describe an expense in a sentence").getAttribute("maxlength")).toBe("300");
    expect(form.getByRole("button", { name: "Draft expense" }).disabled).toBe(true);
    typeSentence("   ");
    expect(form.getByRole("button", { name: "Draft expense" }).disabled).toBe(true);
    typeSentence("dinner 900");
    expect(form.getByRole("button", { name: "Draft expense" }).disabled).toBe(false);
  });

  test("sends the trimmed sentence for this group, then opens the form filled with the draft", async () => {
    const api = makeGroupScreenApi();
    api.draftExpense.mockResolvedValue(draftFor());
    await openGroup(api);

    typeSentence("  dinner 900, Bela paid, just us two  ");
    fireEvent.click(quickAdd().getByRole("button", { name: "Draft expense" }));

    const form = await screen.findByRole("form", { name: "Add expense" });
    expect(api.draftExpense).toHaveBeenCalledWith(GROUP_ID, "dinner 900, Bela paid, just us two");
    const fields = within(form);
    expect(fields.getByLabelText("Description").value).toBe("Dinner");
    expect(fields.getByLabelText("Amount (₹)").value).toBe("900");
    expect(fields.getByLabelText("Paid by").value).toBe(BELA);
    expect(fields.getByLabelText("Category").value).toBe("Food");
    expect(fields.getByRole("checkbox", { name: "Asha" }).checked).toBe(true);
    expect(fields.getByRole("checkbox", { name: "Bela" }).checked).toBe(true);
    expect(fields.getByRole("checkbox", { name: "Chirag" }).checked).toBe(false);
    expect(screen.getByText("Each share: Asha ₹450.00, Bela ₹450.00. (Any odd paise go to the first people in the list.)")).toBeTruthy();
    expect(api.createExpense).not.toHaveBeenCalled(); // nothing is saved by drafting
  });

  test("the sentence box is cleared after drafting", async () => {
    const api = makeGroupScreenApi();
    api.draftExpense.mockResolvedValue(draftFor());
    await openGroup(api);
    typeSentence("dinner 900");
    fireEvent.click(quickAdd().getByRole("button", { name: "Draft expense" }));
    await screen.findByRole("form", { name: "Add expense" });
    expect(quickAdd().getByLabelText("Describe an expense in a sentence").value).toBe("");
  });

  test("says the draft came from the AI model, and lists what could not be used", async () => {
    const api = makeGroupScreenApi();
    api.draftExpense.mockResolvedValue(draftFor({ notes: ['"Zed" is not in the group: choose who paid.'] }));
    await openGroup(api);
    typeSentence("dinner 900, Zed paid");
    fireEvent.click(quickAdd().getByRole("button", { name: "Draft expense" }));

    const notice = await screen.findByRole("note");
    expect(within(notice).getByText("Drafted by the AI model from your sentence. Check every field before adding.")).toBeTruthy();
    expect(within(notice).getByText('"Zed" is not in the group: choose who paid.')).toBeTruthy();
  });

  test("a draft made without the model shows only the notes (which say so), not the model line", async () => {
    const api = makeGroupScreenApi();
    api.draftExpense.mockResolvedValue(draftFor({ source: "fallback", notes: ["Drafted without the AI model: check every field."] }));
    await openGroup(api);
    typeSentence("dinner 900");
    fireEvent.click(quickAdd().getByRole("button", { name: "Draft expense" }));

    const notice = await screen.findByRole("note");
    expect(within(notice).getByText("Drafted without the AI model: check every field.")).toBeTruthy();
    expect(within(notice).queryByText(/Drafted by the AI model/)).toBeNull();
  });

  test("a draft with nothing to report shows no empty list", async () => {
    const api = makeGroupScreenApi();
    api.draftExpense.mockResolvedValue(draftFor({ source: "fallback", notes: [] }));
    await openGroup(api);
    typeSentence("dinner 900");
    fireEvent.click(quickAdd().getByRole("button", { name: "Draft expense" }));
    await screen.findByRole("form", { name: "Add expense" });
    expect(screen.queryByRole("list", { name: "" })).toBeNull();
    expect(within(screen.getByRole("note")).queryAllByRole("listitem")).toHaveLength(0);
  });

  test("adding the drafted expense sends the checked form, including its category, and loads the screen again", async () => {
    const api = makeGroupScreenApi();
    api.draftExpense.mockResolvedValue(draftFor());
    api.createExpense.mockResolvedValue(expense());
    await openGroup(api);
    typeSentence("dinner 900");
    fireEvent.click(quickAdd().getByRole("button", { name: "Draft expense" }));
    await screen.findByRole("form", { name: "Add expense" });

    fireEvent.click(expenseForm().getByRole("button", { name: "Add expense" }));

    await waitFor(() =>
      expect(api.createExpense).toHaveBeenCalledWith(GROUP_ID, {
        description: "Dinner",
        payerId: BELA,
        totalPaise: 90000,
        shares: [{ memberId: ASHA, amountPaise: 45000 }, { memberId: BELA, amountPaise: 45000 }],
        category: "Food",
      })
    );
    await waitFor(() => expect(api.listExpenses).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("form", { name: "Add expense" })).toBeNull());
  });

  test("a draft with no amount cannot be added until the amount is typed", async () => {
    const api = makeGroupScreenApi();
    api.draftExpense.mockResolvedValue(draftFor({ amountText: "", notes: ["The amount could not be read: type it in."] }));
    await openGroup(api);
    typeSentence("dinner");
    fireEvent.click(quickAdd().getByRole("button", { name: "Draft expense" }));
    await screen.findByRole("form", { name: "Add expense" });

    fireEvent.click(expenseForm().getByRole("button", { name: "Add expense" }));
    expect((await screen.findAllByText(/amount/i)).length).toBeGreaterThan(0);
    expect(api.createExpense).not.toHaveBeenCalled();
  });

  test("a second draft replaces the first: the form starts again from the new draft", async () => {
    const api = makeGroupScreenApi();
    api.draftExpense.mockResolvedValueOnce(draftFor()).mockResolvedValueOnce(draftFor({ description: "Taxi", amountText: "250", category: "Travel", payerId: ASHA, participantIds: [ASHA, CHIRAG] }));
    await openGroup(api);

    typeSentence("dinner 900");
    fireEvent.click(quickAdd().getByRole("button", { name: "Draft expense" }));
    await screen.findByRole("form", { name: "Add expense" });
    fireEvent.change(expenseForm().getByLabelText("Description"), { target: { value: "edited by hand" } });

    typeSentence("taxi 250");
    fireEvent.click(quickAdd().getByRole("button", { name: "Draft expense" }));
    await waitFor(() => expect(expenseForm().getByLabelText("Description").value).toBe("Taxi"));
    expect(expenseForm().getByLabelText("Amount (₹)").value).toBe("250");
    expect(expenseForm().getByLabelText("Category").value).toBe("Travel");
    expect(screen.getAllByRole("form", { name: "Add expense" })).toHaveLength(1);
  });

  test("Cancel closes the drafted form and its notice", async () => {
    const api = makeGroupScreenApi();
    api.draftExpense.mockResolvedValue(draftFor({ notes: ["something"] }));
    await openGroup(api);
    typeSentence("dinner 900");
    fireEvent.click(quickAdd().getByRole("button", { name: "Draft expense" }));
    await screen.findByRole("form", { name: "Add expense" });

    fireEvent.click(expenseForm().getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("form", { name: "Add expense" })).toBeNull();
    expect(screen.queryByRole("note")).toBeNull();
    expect(screen.getByRole("button", { name: "Add an expense" })).toBeTruthy();
  });

  test("shows the server's reason when drafting fails, keeps the sentence, and opens no form", async () => {
    const api = makeGroupScreenApi();
    api.draftExpense.mockRejectedValue(apiError(429, "rate_limited", "too many suggestions; wait a moment and try again"));
    await openGroup(api);
    typeSentence("dinner 900");
    fireEvent.click(quickAdd().getByRole("button", { name: "Draft expense" }));

    expect((await screen.findByRole("alert")).textContent).toBe("too many suggestions; wait a moment and try again");
    expect(quickAdd().getByLabelText("Describe an expense in a sentence").value).toBe("dinner 900");
    expect(screen.queryByRole("form", { name: "Add expense" })).toBeNull();
  });

  test("the button says it is working and cannot be pressed twice while a draft is made", async () => {
    const api = makeGroupScreenApi();
    const pending = deferred();
    api.draftExpense.mockReturnValue(pending.promise);
    await openGroup(api);
    typeSentence("dinner 900");
    fireEvent.click(quickAdd().getByRole("button", { name: "Draft expense" }));

    const working = await quickAdd().findByRole("button", { name: "Drafting…" });
    expect(working.disabled).toBe(true);
    fireEvent.click(working);
    expect(api.draftExpense).toHaveBeenCalledTimes(1);

    pending.resolve(draftFor());
    await screen.findByRole("form", { name: "Add expense" });
  });

  test("members who left are not offered in the drafted form, and a draft that names them falls back to those who are in", async () => {
    const withLeaver = { ...group, members: [group.members[0], { ...group.members[1], left: true }, group.members[2]] };
    const api = makeGroupScreenApi();
    api.getGroup.mockResolvedValue(withLeaver);
    api.draftExpense.mockResolvedValue(draftFor({ payerId: BELA, participantIds: [ASHA, BELA, CHIRAG] }));
    await openGroup(api);
    typeSentence("dinner 900");
    fireEvent.click(quickAdd().getByRole("button", { name: "Draft expense" }));

    const form = within(await screen.findByRole("form", { name: "Add expense" }));
    expect(form.queryByRole("checkbox", { name: "Bela" })).toBeNull();
    expect(form.getByLabelText("Paid by").value).toBe(ASHA);
    expect(form.getByRole("checkbox", { name: "Asha" }).checked).toBe(true);
    expect(form.getByRole("checkbox", { name: "Chirag" }).checked).toBe(true);

    // what is saved agrees with what is shown: the payer is Asha, not the member who left
    api.createExpense.mockResolvedValue(expense());
    fireEvent.click(form.getByRole("button", { name: "Add expense" }));
    await waitFor(() => expect(api.createExpense).toHaveBeenCalledTimes(1));
    expect(api.createExpense.mock.calls[0][1].payerId).toBe(ASHA);
    expect(api.createExpense.mock.calls[0][1].shares.map((share) => share.memberId)).toEqual([ASHA, CHIRAG]);
  });

  test("a drafted form keeps the draft's category: leaving the description box does not ask for another", async () => {
    const api = makeGroupScreenApi();
    api.draftExpense.mockResolvedValue(draftFor({ category: "Stay" }));
    api.suggestCategory.mockResolvedValue({ category: "Food", source: "model" });
    await openGroup(api);
    typeSentence("hotel 900");
    fireEvent.click(quickAdd().getByRole("button", { name: "Draft expense" }));
    const form = within(await screen.findByRole("form", { name: "Add expense" }));

    fireEvent.blur(form.getByLabelText("Description"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(api.suggestCategory).not.toHaveBeenCalled();
    expect(form.getByLabelText("Category").value).toBe("Stay");
  });

  test("is not offered to someone who left the group", async () => {
    const left = { ...group, members: [{ ...group.members[0], userId: "9".repeat(24), left: true }, ...group.members.slice(1)] };
    const api = makeGroupScreenApi();
    api.getGroup.mockResolvedValue(left);
    await openGroup(api);
    expect(screen.queryByRole("form", { name: "Quick add" })).toBeNull();
  });
});

// ---------- the category in the form ----------

describe("the category field", () => {
  async function openBlankForm(api) {
    await openGroup(api);
    fireEvent.click(screen.getByRole("button", { name: "Add an expense" }));
    return expenseForm();
  }

  function typeDescription(form, text) {
    fireEvent.change(form.getByLabelText("Description"), { target: { value: text } });
  }

  test("offers every category, and starts as Other", async () => {
    const form = await openBlankForm(makeGroupScreenApi());
    const select = form.getByLabelText("Category");
    expect(select.value).toBe("Other");
    expect(within(select).getAllByRole("option").map((option) => option.textContent)).toEqual(CATEGORIES);
  });

  test("leaving the description box asks for a suggestion with the trimmed description and shows where it came from", async () => {
    const api = makeGroupScreenApi();
    api.suggestCategory.mockResolvedValue({ category: "Food", source: "model" });
    const form = await openBlankForm(api);

    typeDescription(form, "  Dinner at Zomato ");
    fireEvent.blur(form.getByLabelText("Description"));

    await waitFor(() => expect(form.getByLabelText("Category").value).toBe("Food"));
    expect(api.suggestCategory).toHaveBeenCalledWith(GROUP_ID, "Dinner at Zomato");
    expect(form.getByText("Suggested by the AI model")).toBeTruthy();
  });

  test("a suggestion from the plain rules says so", async () => {
    const api = makeGroupScreenApi();
    api.suggestCategory.mockResolvedValue({ category: "Travel", source: "fallback" });
    const form = await openBlankForm(api);
    typeDescription(form, "Uber");
    fireEvent.blur(form.getByLabelText("Description"));
    await waitFor(() => expect(form.getByText("Suggested from keywords")).toBeTruthy());
    expect(form.getByLabelText("Category").value).toBe("Travel");
  });

  test("an empty description asks for nothing", async () => {
    const api = makeGroupScreenApi();
    const form = await openBlankForm(api);
    fireEvent.blur(form.getByLabelText("Description"));
    typeDescription(form, "   ");
    fireEvent.blur(form.getByLabelText("Description"));
    expect(api.suggestCategory).not.toHaveBeenCalled();
  });

  test("once the person has chosen a category, nothing overrides it", async () => {
    const api = makeGroupScreenApi();
    api.suggestCategory.mockResolvedValue({ category: "Food", source: "model" });
    const form = await openBlankForm(api);

    fireEvent.change(form.getByLabelText("Category"), { target: { value: "Bills" } });
    typeDescription(form, "Dinner");
    fireEvent.blur(form.getByLabelText("Description"));

    expect(api.suggestCategory).not.toHaveBeenCalled();
    expect(form.getByLabelText("Category").value).toBe("Bills");
  });

  test("choosing a category by hand removes the 'suggested' note", async () => {
    const api = makeGroupScreenApi();
    api.suggestCategory.mockResolvedValue({ category: "Food", source: "model" });
    const form = await openBlankForm(api);
    typeDescription(form, "Dinner");
    fireEvent.blur(form.getByLabelText("Description"));
    await waitFor(() => expect(form.getByText("Suggested by the AI model")).toBeTruthy());

    fireEvent.change(form.getByLabelText("Category"), { target: { value: "Shopping" } });
    expect(form.queryByText(/Suggested/)).toBeNull();
    expect(form.getByLabelText("Category").value).toBe("Shopping");
  });

  test("a suggestion can follow a changed description until the person picks a category", async () => {
    const api = makeGroupScreenApi();
    api.suggestCategory.mockResolvedValueOnce({ category: "Food", source: "model" }).mockResolvedValueOnce({ category: "Travel", source: "model" });
    const form = await openBlankForm(api);

    typeDescription(form, "Dinner");
    fireEvent.blur(form.getByLabelText("Description"));
    await waitFor(() => expect(form.getByLabelText("Category").value).toBe("Food"));
    typeDescription(form, "Uber");
    fireEvent.blur(form.getByLabelText("Description"));
    await waitFor(() => expect(form.getByLabelText("Category").value).toBe("Travel"));
  });

  test("only the newest answer is used: a slow answer to an older description does not overwrite a newer one", async () => {
    const api = makeGroupScreenApi();
    const slow = deferred();
    api.suggestCategory.mockReturnValueOnce(slow.promise).mockResolvedValueOnce({ category: "Travel", source: "model" });
    const form = await openBlankForm(api);

    typeDescription(form, "Dinner");
    fireEvent.blur(form.getByLabelText("Description")); // slow
    typeDescription(form, "Uber");
    fireEvent.blur(form.getByLabelText("Description")); // fast
    await waitFor(() => expect(form.getByLabelText("Category").value).toBe("Travel"));

    slow.resolve({ category: "Food", source: "model" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(form.getByLabelText("Category").value).toBe("Travel");
  });

  test("a failed suggestion changes nothing and shows no error", async () => {
    const api = makeGroupScreenApi();
    api.suggestCategory.mockRejectedValue(apiError(429, "rate_limited", "too many suggestions"));
    const form = await openBlankForm(api);
    typeDescription(form, "Dinner");
    fireEvent.blur(form.getByLabelText("Description"));

    await waitFor(() => expect(api.suggestCategory).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(form.getByLabelText("Category").value).toBe("Other");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(form.queryByText(/^Suggested (by|from)/)).toBeNull(); // the balances panel also says "Suggested payments"
  });

  test("the category shown is the category saved", async () => {
    const api = makeGroupScreenApi();
    api.suggestCategory.mockResolvedValue({ category: "Food", source: "model" });
    api.createExpense.mockResolvedValue(expense());
    const form = await openBlankForm(api);

    typeDescription(form, "Dinner");
    fireEvent.change(form.getByLabelText("Amount (₹)"), { target: { value: "30" } });
    fireEvent.blur(form.getByLabelText("Description"));
    await waitFor(() => expect(form.getByLabelText("Category").value).toBe("Food"));
    fireEvent.click(form.getByRole("button", { name: "Add expense" }));

    await waitFor(() => expect(api.createExpense).toHaveBeenCalledTimes(1));
    expect(api.createExpense.mock.calls[0][1].category).toBe("Food");
  });
});

// ---------- the category of expenses already saved ----------

describe("the category of a saved expense", () => {
  test("is shown on the expense, and nothing is shown for an expense without one", async () => {
    const api = makeGroupScreenApi({ expenses: [expense({ category: "Travel" }), expense({ id: "f".repeat(24), description: "Old one" })] });
    await openGroup(api);
    const rows = screen.getAllByRole("listitem").filter((item) => item.classList.contains("expense-card"));
    expect(within(rows[0]).getByText("Travel")).toBeTruthy();
    for (const category of CATEGORIES) {
      expect(within(rows[1]).queryByText(category)).toBeNull();
    }
  });

  test("the edit form starts with the expense's category, does not suggest one on its own, and saves a changed one", async () => {
    const api = makeGroupScreenApi({ expenses: [expense({ category: "Travel" })] });
    api.updateExpense.mockResolvedValue(expense({ category: "Bills", version: 3 }));
    await openGroup(api);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));

    const form = within(screen.getByRole("form", { name: "Save changes" }));
    expect(form.getByLabelText("Category").value).toBe("Travel");
    fireEvent.change(form.getByLabelText("Description"), { target: { value: "Dinner again" } });
    fireEvent.blur(form.getByLabelText("Description"));
    expect(api.suggestCategory).not.toHaveBeenCalled();

    fireEvent.change(form.getByLabelText("Category"), { target: { value: "Bills" } });
    fireEvent.click(form.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.updateExpense).toHaveBeenCalledTimes(1));
    expect(api.updateExpense.mock.calls[0][0]).toBe(EXPENSE_ID);
    expect(api.updateExpense.mock.calls[0][2].category).toBe("Bills");
  });

  test("the history of an expense names the category each earlier version had", async () => {
    const api = makeGroupScreenApi({ expenses: [expense({ category: "Bills", version: 2 })] });
    api.getExpense.mockResolvedValue({
      ...expense({ category: "Bills", version: 2 }),
      history: [{ version: 1, description: "Dinner", payerId: ASHA, totalPaise: 9000, shares: [], category: "Food", replacedAt: "2026-10-02T11:00:00.000Z" }],
    });
    await openGroup(api);
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    const history = await screen.findByRole("list", { name: "Earlier versions" });
    expect(within(history).getByText(/Version 1: Dinner, ₹90\.00, paid by Asha, Food \(replaced/)).toBeTruthy();
  });
});
