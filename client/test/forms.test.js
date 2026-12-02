import { describe, test, expect } from "vitest";
import {
  parseMemberNames,
  emptyExpenseForm,
  formFromExpense,
  previewEqualShares,
  allocationSummary,
  buildExpensePayload,
  emptySettlementForm,
  buildSettlementPayload,
} from "../src/lib/forms.js";

const members = [
  { id: "a".repeat(24), name: "Asha" },
  { id: "b".repeat(24), name: "Bela" },
  { id: "c".repeat(24), name: "Chirag" },
];
const [asha, bela, chirag] = members.map((member) => member.id);

function filledForm(changes = {}) {
  return { ...emptyExpenseForm(members), description: "Dinner", amountText: "100.00", ...changes };
}

describe("parseMemberNames", () => {
  test("splits on new lines and commas, trims, and drops empty entries", () => {
    expect(parseMemberNames("Asha, Bela\nChirag")).toEqual(["Asha", "Bela", "Chirag"]);
    expect(parseMemberNames("  Asha  ,, \n\n Bela ")).toEqual(["Asha", "Bela"]);
    expect(parseMemberNames("")).toEqual([]);
    expect(parseMemberNames(" , \n ")).toEqual([]);
  });
});

describe("emptyExpenseForm", () => {
  test("starts with the first member as payer and everyone sharing equally", () => {
    expect(emptyExpenseForm(members)).toEqual({
      description: "",
      amountText: "",
      payerId: asha,
      participantIds: [asha, bela, chirag],
      category: "Other",
      splitMode: "equal",
      exactAmountTexts: {},
    });
  });
});

describe("buildExpensePayload: equal split", () => {
  test("100.00 between three: the odd paise goes to the first in the member order", () => {
    const built = buildExpensePayload(filledForm(), members);
    expect(built).toEqual({
      ok: true,
      payload: {
        description: "Dinner",
        payerId: asha,
        totalPaise: 10000,
        shares: [
          { memberId: asha, amountPaise: 3334 },
          { memberId: bela, amountPaise: 3333 },
          { memberId: chirag, amountPaise: 3333 },
        ],
        category: "Other",
      },
    });
  });

  test("only the chosen participants share, and always in the group's order", () => {
    const form = filledForm({ participantIds: [chirag, asha], amountText: "9" });
    const built = buildExpensePayload(form, members);
    expect(built.payload.shares).toEqual([
      { memberId: asha, amountPaise: 450 },
      { memberId: chirag, amountPaise: 450 },
    ]);
  });

  test("the payer need not be one of the participants", () => {
    const form = filledForm({ payerId: bela, participantIds: [asha] });
    const built = buildExpensePayload(form, members);
    expect(built.ok).toBe(true);
    expect(built.payload.payerId).toBe(bela);
  });

  test("trims the description", () => {
    expect(buildExpensePayload(filledForm({ description: "  Taxi  " }), members).payload.description).toBe("Taxi");
  });

  test("the shares always add up to the total (a sweep of amounts and group sizes)", () => {
    for (let paise = 1; paise <= 400; paise += 7) {
      for (let count = 1; count <= 3; count++) {
        const form = filledForm({ amountText: `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, "0")}`, participantIds: members.slice(0, count).map((m) => m.id) });
        const built = buildExpensePayload(form, members);
        expect(built.ok).toBe(true);
        expect(built.payload.shares.reduce((sum, share) => sum + share.amountPaise, 0)).toBe(paise);
      }
    }
  });
});

describe("buildExpensePayload: exact split", () => {
  function exactForm(texts, changes = {}) {
    return filledForm({ splitMode: "exact", exactAmountTexts: texts, ...changes });
  }

  test("uses the typed amounts when they add up to the total", () => {
    const form = exactForm({ [asha]: "50", [bela]: "30.50", [chirag]: "19.50" });
    expect(buildExpensePayload(form, members)).toEqual({
      ok: true,
      payload: {
        description: "Dinner",
        payerId: asha,
        totalPaise: 10000,
        shares: [
          { memberId: asha, amountPaise: 5000 },
          { memberId: bela, amountPaise: 3050 },
          { memberId: chirag, amountPaise: 1950 },
        ],
        category: "Other",
      },
    });
  });

  test("a share of 0 is allowed", () => {
    const form = exactForm({ [asha]: "100", [bela]: "0", [chirag]: "0.00" });
    expect(buildExpensePayload(form, members).ok).toBe(true);
  });

  test("says by how much the shares are off", () => {
    const form = exactForm({ [asha]: "50", [bela]: "30", [chirag]: "19" });
    expect(buildExpensePayload(form, members)).toEqual({
      ok: false,
      errors: ["The shares add up to ₹99.00, but the amount is ₹100.00."],
    });
  });

  test("names the person whose share cannot be read, and a missing share counts as unreadable", () => {
    const form = exactForm({ [asha]: "50", [bela]: "abc" });
    const built = buildExpensePayload(form, members);
    expect(built.ok).toBe(false);
    expect(built.errors[0]).toMatch(/^Bela: Enter an amount/);
    expect(built.errors[1]).toMatch(/^Chirag: Enter an amount/);
  });

  test("ignores amounts typed for people who are no longer sharing", () => {
    const form = exactForm({ [asha]: "60", [bela]: "40", [chirag]: "999" }, { participantIds: [asha, bela] });
    const built = buildExpensePayload(form, members);
    expect(built.ok).toBe(true);
    expect(built.payload.shares).toHaveLength(2);
  });
});

describe("buildExpensePayload: problems", () => {
  test("collects every problem at once", () => {
    const form = { ...emptyExpenseForm(members), payerId: "", participantIds: [] };
    expect(buildExpensePayload(form, members)).toEqual({
      ok: false,
      errors: [
        "Enter a description.",
        "Enter an amount in rupees, like 12 or 12.50 (at most two decimals).",
        "Choose who paid.",
        "Choose at least one person to share the expense.",
      ],
    });
  });

  test("an amount of zero is refused", () => {
    expect(buildExpensePayload(filledForm({ amountText: "0" }), members).errors).toEqual(["The amount must be greater than zero."]);
  });

  test("an unknown payer is refused", () => {
    expect(buildExpensePayload(filledForm({ payerId: "x".repeat(24) }), members).errors).toEqual(["Choose who paid."]);
  });

  test("a description of only spaces is refused", () => {
    expect(buildExpensePayload(filledForm({ description: "   " }), members).errors).toEqual(["Enter a description."]);
  });
});

describe("previews", () => {
  test("previewEqualShares shows the split, or null while the form is not usable", () => {
    expect(previewEqualShares(filledForm(), members).map((share) => share.amountPaise)).toEqual([3334, 3333, 3333]);
    expect(previewEqualShares(filledForm({ amountText: "" }), members)).toBeNull();
    expect(previewEqualShares(filledForm({ amountText: "0" }), members)).toBeNull();
    expect(previewEqualShares(filledForm({ participantIds: [] }), members)).toBeNull();
  });

  test("allocationSummary adds up the typed shares of the chosen people", () => {
    const form = filledForm({ splitMode: "exact", exactAmountTexts: { [asha]: "40", [bela]: "x", [chirag]: "10.25" } });
    expect(allocationSummary(form, members)).toEqual({ allocatedPaise: 5025, totalPaise: 10000 });
    expect(allocationSummary(filledForm({ amountText: "nope" }), members)).toBeNull();
  });
});

describe("formFromExpense", () => {
  const equalExpense = {
    description: "Dinner",
    totalPaise: 10000,
    payerId: bela,
    shares: [
      { memberId: asha, amountPaise: 3334 },
      { memberId: bela, amountPaise: 3333 },
      { memberId: chirag, amountPaise: 3333 },
    ],
  };

  test("an equally split expense opens in equal mode with its amount as text", () => {
    const form = formFromExpense(equalExpense, members);
    expect(form).toMatchObject({ description: "Dinner", amountText: "100.00", payerId: bela, splitMode: "equal", participantIds: [asha, bela, chirag] });
  });

  test("an unevenly split expense opens in exact mode with every share filled in", () => {
    const uneven = { ...equalExpense, shares: [{ memberId: asha, amountPaise: 7000 }, { memberId: chirag, amountPaise: 3000 }] };
    const form = formFromExpense(uneven, members);
    expect(form.splitMode).toBe("exact");
    expect(form.participantIds).toEqual([asha, chirag]);
    expect(form.exactAmountTexts).toEqual({ [asha]: "70.00", [chirag]: "30.00" });
  });

  test("what a form built is what the same form reads back as (round trip)", () => {
    const built = buildExpensePayload(filledForm({ participantIds: [asha, chirag], amountText: "45.67" }), members);
    const again = formFromExpense({ ...built.payload }, members);
    expect(buildExpensePayload(again, members)).toEqual(built);
  });
});

describe("settlement form", () => {
  test("starts with the first two members", () => {
    expect(emptySettlementForm(members)).toEqual({ fromMemberId: asha, toMemberId: bela, amountText: "" });
  });

  test("builds the payload for the API", () => {
    const built = buildSettlementPayload({ fromMemberId: bela, toMemberId: asha, amountText: "25.5" }, members);
    expect(built).toEqual({ ok: true, payload: { fromMemberId: bela, toMemberId: asha, amountPaise: 2550 } });
  });

  test("refuses the same person twice, an unreadable or zero amount, and unknown people", () => {
    expect(buildSettlementPayload({ fromMemberId: asha, toMemberId: asha, amountText: "5" }, members).errors).toEqual(["Choose two different people."]);
    expect(buildSettlementPayload({ fromMemberId: asha, toMemberId: bela, amountText: "0" }, members).errors).toEqual(["The amount must be greater than zero."]);
    expect(buildSettlementPayload({ fromMemberId: asha, toMemberId: bela, amountText: "x" }, members).ok).toBe(false);
    expect(buildSettlementPayload({ fromMemberId: "", toMemberId: "", amountText: "5" }, members).errors).toEqual(["Choose who is paying.", "Choose who is being paid."]);
  });
});
