// Turning what the user typed into what the API expects, and back. Plain functions, no React.
// These checks only save a round trip: the API checks everything again and has the final word.

import { splitEqually } from "../../../src/splits.js";
import { CATEGORIES, DEFAULT_CATEGORY } from "../../../src/categories.js";
import { parseAmountText, paiseToAmountText, formatPaise } from "./money.js";

// ----- groups -----

// "Asha, Bela\nChirag" -> ["Asha", "Bela", "Chirag"]
export function parseMemberNames(text) {
  return text
    .split(/[\n,]/)
    .map((name) => name.trim())
    .filter((name) => name !== "");
}

// ----- expenses -----
//
// The state of the expense form:
//   { description, amountText, payerId, participantIds: [ids], category, splitMode: "equal" | "exact",
//     exactAmountTexts: { [memberId]: "12.50" } }

export function emptyExpenseForm(members) {
  return {
    description: "",
    amountText: "",
    payerId: members.length > 0 ? members[0].id : "",
    participantIds: members.map((member) => member.id),
    category: DEFAULT_CATEGORY,
    splitMode: "equal",
    exactAmountTexts: {},
  };
}

// A draft from the API (see api/client.js, draftExpense) -> the form state, shared equally. Only
// what the group really has is used: a payer or participant that is not among `members` is
// dropped, and the form's own defaults (the first member pays, everybody shares) fill the gap.
export function formFromDraft(draft, members) {
  const blank = emptyExpenseForm(members);
  const memberIds = members.map((member) => member.id);
  const participantIds = draft.participantIds.filter((id) => memberIds.includes(id));
  return {
    ...blank,
    description: draft.description,
    amountText: draft.amountText,
    payerId: memberIds.includes(draft.payerId) ? draft.payerId : blank.payerId,
    participantIds: participantIds.length > 0 ? participantIds : blank.participantIds,
    category: CATEGORIES.includes(draft.category) ? draft.category : DEFAULT_CATEGORY,
  };
}

// The participants in the order of the group's members (so equal splits are always given out
// in the same order, and the first members get any extra paise).
function orderedParticipants(form, members) {
  return members.map((member) => member.id).filter((id) => form.participantIds.includes(id));
}

// A stored expense -> the form state for editing it.
export function formFromExpense(expense, members) {
  const participantIds = expense.shares.map((share) => share.memberId);
  const exactAmountTexts = {};
  for (const share of expense.shares) {
    exactAmountTexts[share.memberId] = paiseToAmountText(share.amountPaise);
  }

  // "equal" if the stored shares are exactly what an equal split would give; otherwise "exact".
  const ordered = members.map((member) => member.id).filter((id) => participantIds.includes(id));
  const equalShares = splitEqually(expense.totalPaise, ordered);
  const isEqual = equalShares.every((share) => {
    const stored = expense.shares.find((item) => item.memberId === share.memberId);
    return stored !== undefined && stored.amountPaise === share.amountPaise;
  });

  return {
    description: expense.description,
    amountText: paiseToAmountText(expense.totalPaise),
    payerId: expense.payerId,
    participantIds,
    category: expense.category ?? DEFAULT_CATEGORY,
    splitMode: isEqual ? "equal" : "exact",
    exactAmountTexts,
  };
}

// What an equal split of the typed amount would be, for showing before the user saves.
// Returns null while the amount or the participants are not usable yet.
export function previewEqualShares(form, members) {
  const amount = parseAmountText(form.amountText);
  const participants = orderedParticipants(form, members);
  if (!amount.ok || amount.paise === 0 || participants.length === 0) {
    return null;
  }
  return splitEqually(amount.paise, participants);
}

// For the exact split: how much of the total is given out so far.
// Returns { allocatedPaise, totalPaise } or null when the total is not usable yet.
export function allocationSummary(form, members) {
  const amount = parseAmountText(form.amountText);
  if (!amount.ok) {
    return null;
  }
  let allocatedPaise = 0;
  for (const id of orderedParticipants(form, members)) {
    const parsed = parseAmountText(form.exactAmountTexts[id] ?? "");
    if (parsed.ok) {
      allocatedPaise += parsed.paise;
    }
  }
  return { allocatedPaise, totalPaise: amount.paise };
}

// The form state -> { ok: true, payload } for the API, or { ok: false, errors: [text, ...] }.
export function buildExpensePayload(form, members) {
  const errors = [];

  const description = form.description.trim();
  if (description === "") {
    errors.push("Enter a description.");
  }

  const amount = parseAmountText(form.amountText);
  if (!amount.ok) {
    errors.push(amount.message);
  } else if (amount.paise === 0) {
    errors.push("The amount must be greater than zero.");
  }

  if (!members.some((member) => member.id === form.payerId)) {
    errors.push("Choose who paid.");
  }

  const participants = orderedParticipants(form, members);
  if (participants.length === 0) {
    errors.push("Choose at least one person to share the expense.");
  }

  let shares = null;
  if (errors.length === 0 && form.splitMode === "equal") {
    shares = splitEqually(amount.paise, participants);
  }
  if (errors.length === 0 && form.splitMode === "exact") {
    shares = [];
    let allocatedPaise = 0;
    for (const id of participants) {
      const parsed = parseAmountText(form.exactAmountTexts[id] ?? "");
      const name = members.find((member) => member.id === id).name;
      if (!parsed.ok) {
        errors.push(`${name}: ${parsed.message}`);
      } else {
        shares.push({ memberId: id, amountPaise: parsed.paise });
        allocatedPaise += parsed.paise;
      }
    }
    if (errors.length === 0 && allocatedPaise !== amount.paise) {
      errors.push(`The shares add up to ${formatPaise(allocatedPaise)}, but the amount is ${formatPaise(amount.paise)}.`);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, payload: { description, payerId: form.payerId, totalPaise: amount.paise, shares, category: form.category } };
}

// ----- settlements -----
//
// The state of the settlement form: { fromMemberId, toMemberId, amountText }

export function emptySettlementForm(members) {
  return {
    fromMemberId: members.length > 0 ? members[0].id : "",
    toMemberId: members.length > 1 ? members[1].id : "",
    amountText: "",
  };
}

// A payment draft from the API (see api/client.js, draftExpense: { kind: "payment", amountText,
// fromMemberId, toMemberId }) -> the settlement form's state. A person the draft could not work
// out (null) or that is not among `members` stays empty, so the form asks instead of guessing.
export function formFromPaymentDraft(draft, members) {
  const memberIds = members.map((member) => member.id);
  return {
    fromMemberId: memberIds.includes(draft.fromMemberId) ? draft.fromMemberId : "",
    toMemberId: memberIds.includes(draft.toMemberId) ? draft.toMemberId : "",
    amountText: draft.amountText,
  };
}

export function buildSettlementPayload(form, members) {
  const errors = [];
  const known = (id) => members.some((member) => member.id === id);

  if (!known(form.fromMemberId)) errors.push("Choose who is paying.");
  if (!known(form.toMemberId)) errors.push("Choose who is being paid.");
  if (known(form.fromMemberId) && form.fromMemberId === form.toMemberId) {
    errors.push("Choose two different people.");
  }

  const amount = parseAmountText(form.amountText);
  if (!amount.ok) {
    errors.push(amount.message);
  } else if (amount.paise === 0) {
    errors.push("The amount must be greater than zero.");
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    payload: { fromMemberId: form.fromMemberId, toMemberId: form.toMemberId, amountPaise: amount.paise },
  };
}
