// The category and draft parts of the form library, and the API client's two suggestion methods.

import { describe, test, expect, vi } from "vitest";
import { emptyExpenseForm, formFromDraft, formFromExpense, formFromPaymentDraft, buildExpensePayload, buildSettlementPayload } from "../src/lib/forms.js";
import { createApiClient } from "../src/api/client.js";
import { CATEGORIES } from "../../src/categories.js";

const members = [
  { id: "a".repeat(24), name: "Asha" },
  { id: "b".repeat(24), name: "Bela" },
  { id: "c".repeat(24), name: "Chirag" },
];
const [asha, bela, chirag] = members.map((member) => member.id);

function draft(changes = {}) {
  return {
    description: "Dinner",
    amountText: "900",
    payerId: bela,
    participantIds: [asha, bela],
    category: "Food",
    notes: [],
    source: "model",
    ...changes,
  };
}

describe("the category in the form", () => {
  test("a new form starts as 'Other'", () => {
    expect(emptyExpenseForm(members).category).toBe("Other");
  });

  test("an expense being edited brings its category, and one without a category counts as 'Other'", () => {
    const expense = { description: "x", totalPaise: 1000, payerId: asha, shares: [{ memberId: asha, amountPaise: 1000 }], category: "Travel" };
    expect(formFromExpense(expense, members).category).toBe("Travel");
    const { category, ...oldExpense } = expense;
    expect(category).toBe("Travel");
    expect(formFromExpense(oldExpense, members).category).toBe("Other");
  });

  test("the category goes into what is sent to the API", () => {
    const form = { ...emptyExpenseForm(members), description: "Dinner", amountText: "30", category: "Food" };
    const built = buildExpensePayload(form, members);
    expect(built.ok).toBe(true);
    expect(built.payload.category).toBe("Food");
  });
});

describe("formFromDraft", () => {
  test("fills the form from the draft: description, amount, payer, participants and category, shared equally", () => {
    expect(formFromDraft(draft(), members)).toEqual({
      description: "Dinner",
      amountText: "900",
      payerId: bela,
      participantIds: [asha, bela],
      category: "Food",
      splitMode: "equal",
      exactAmountTexts: {},
    });
  });

  test("a payer who is not among the members is replaced by the form's own default (the first member)", () => {
    for (const payerId of [null, undefined, "z".repeat(24), ""]) {
      expect(formFromDraft(draft({ payerId }), members).payerId).toBe(asha);
    }
  });

  test("participants who are not among the members are dropped; if none are left, everybody shares", () => {
    expect(formFromDraft(draft({ participantIds: [chirag, "z".repeat(24)] }), members).participantIds).toEqual([chirag]);
    expect(formFromDraft(draft({ participantIds: ["z".repeat(24)] }), members).participantIds).toEqual([asha, bela, chirag]);
    expect(formFromDraft(draft({ participantIds: [] }), members).participantIds).toEqual([asha, bela, chirag]);
  });

  test("members who are no longer in the group (not in `members`) are not used even if the draft names them", () => {
    const stillIn = [members[0], members[2]];
    const form = formFromDraft(draft({ payerId: bela, participantIds: [asha, bela, chirag] }), stillIn);
    expect(form.payerId).toBe(asha);
    expect(form.participantIds).toEqual([asha, chirag]);
  });

  test("a category that is not on the list becomes 'Other'; every listed category is kept", () => {
    expect(formFromDraft(draft({ category: "Groceries" }), members).category).toBe("Other");
    expect(formFromDraft(draft({ category: undefined }), members).category).toBe("Other");
    for (const category of CATEGORIES) {
      expect(formFromDraft(draft({ category }), members).category).toBe(category);
    }
  });

  test("the form made from a draft can be turned into a payload the API accepts", () => {
    const built = buildExpensePayload(formFromDraft(draft(), members), members);
    expect(built).toEqual({
      ok: true,
      payload: {
        description: "Dinner",
        payerId: bela,
        totalPaise: 90000,
        shares: [{ memberId: asha, amountPaise: 45000 }, { memberId: bela, amountPaise: 45000 }],
        category: "Food",
      },
    });
  });

  test("a draft with no amount gives a form that cannot be saved until the amount is typed", () => {
    const built = buildExpensePayload(formFromDraft(draft({ amountText: "" }), members), members);
    expect(built.ok).toBe(false);
  });
});

// ---------- the API client ----------

function fakeFetch(status, body) {
  const calls = [];
  const fetchImpl = vi.fn(async (url, options) => {
    calls.push({ url, options });
    return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) };
  });
  return { fetchImpl, calls };
}

const groupId = "0123456789abcdef01234567";

describe("suggestion requests", () => {
  test("suggestCategory: POST /groups/:id/suggestions/category with the description; returns { category, source }", async () => {
    const { fetchImpl, calls } = fakeFetch(200, { category: "Food", source: "model" });
    expect(await createApiClient({ fetchImpl }).suggestCategory(groupId, "Dinner")).toEqual({ category: "Food", source: "model" });
    expect(calls[0].url).toBe(`/groups/${groupId}/suggestions/category`);
    expect(calls[0].options.method).toBe("POST");
    expect(JSON.parse(calls[0].options.body)).toEqual({ description: "Dinner" });
  });

  test("draftExpense: POST /groups/:id/suggestions/draft with the text; returns the draft", async () => {
    const answer = draft();
    const { fetchImpl, calls } = fakeFetch(200, answer);
    expect(await createApiClient({ fetchImpl }).draftExpense(groupId, "dinner 900")).toEqual(answer);
    expect(calls[0].url).toBe(`/groups/${groupId}/suggestions/draft`);
    expect(calls[0].options.method).toBe("POST");
    expect(JSON.parse(calls[0].options.body)).toEqual({ text: "dinner 900" });
  });

  test("the group id is encoded in the path", async () => {
    const { fetchImpl, calls } = fakeFetch(200, {});
    await createApiClient({ fetchImpl }).suggestCategory("a/b", "x");
    expect(calls[0].url).toBe("/groups/a%2Fb/suggestions/category");
  });

  test("a refusal becomes an ApiError with the server's status, code and message", async () => {
    const { fetchImpl } = fakeFetch(429, { error: { code: "rate_limited", message: "too many suggestions; wait a moment and try again" } });
    await expect(createApiClient({ fetchImpl }).draftExpense(groupId, "x")).rejects.toMatchObject({
      status: 429,
      code: "rate_limited",
      message: "too many suggestions; wait a moment and try again",
    });
  });
});

// ---------- payment drafts ----------

describe("formFromPaymentDraft", () => {
  const members = [
    { id: "a".repeat(24), name: "Asha" },
    { id: "b".repeat(24), name: "Bela" },
  ];

  test("fills who paid, who was paid and the amount", () => {
    expect(formFromPaymentDraft({ kind: "payment", amountText: "250.50", fromMemberId: members[1].id, toMemberId: members[0].id }, members)).toEqual({
      fromMemberId: members[1].id,
      toMemberId: members[0].id,
      amountText: "250.50",
    });
  });

  test("leaves a person empty when the draft has none or the id is not a member", () => {
    const form = formFromPaymentDraft({ kind: "payment", amountText: "", fromMemberId: null, toMemberId: "9".repeat(24) }, members);
    expect(form).toEqual({ fromMemberId: "", toMemberId: "", amountText: "" });
  });

  test("a form built from a payment draft can be turned into the payload the API wants", () => {
    const form = formFromPaymentDraft({ kind: "payment", amountText: "10", fromMemberId: members[0].id, toMemberId: members[1].id }, members);
    expect(buildSettlementPayload(form, members)).toEqual({ ok: true, payload: { fromMemberId: members[0].id, toMemberId: members[1].id, amountPaise: 1000 } });
    expect(buildSettlementPayload({ ...form, toMemberId: "" }, members).ok).toBe(false);
  });
});
