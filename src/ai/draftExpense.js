// Turning a sentence ("dinner 900 with Bela, Dev paid") into a DRAFT expense for the form.
// Pure functions, no model and no database here.
//
// A draft is only a proposal. There are two kinds. An EXPENSE draft is { kind: "expense",
// description, amountText, payerId, participantIds, category, notes, source }. A PAYMENT draft is
// for a sentence like "Dhanush paid me 1000" (one person giving money to another, which is not a
// shared expense): { kind: "payment", amountText, fromMemberId, toMemberId, notes, source }.
// Nothing in a draft is saved; the person looks at the filled-in form and decides.
// The model's answer is never trusted: every part of it is checked or mapped onto what the
// group really has (the amount with the money rules, names with the group's members, the
// category with the fixed list), and whatever cannot be used is left empty and explained in
// `notes`. The draft is always shared equally between the participants.

import { normalizeCategory } from "../categories.js";
import { parseRupeesToPaise } from "../money.js";
import { MAX_DESCRIPTION_LENGTH } from "../names.js";
import { categoryByKeywords } from "./keywordCategory.js";

const EVERYONE_WORDS = new Set(["everyone", "everybody", "all", "all of us", "us", "the group", "everyone else"]);
const MYSELF_WORDS = new Set(["me", "i", "myself", "my"]);

function lettersAndDigits(text) {
  return text.replace(/[^\p{L}\p{N}]+/gu, " ").trim().toLowerCase();
}

// Text for the description box: single spaces, no control characters, cut to the allowed length.
function cleanDescription(raw) {
  if (typeof raw !== "string") {
    return "";
  }
  const spaced = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return spaced.slice(0, MAX_DESCRIPTION_LENGTH).trim();
}

// The amount as the person would type it in rupees ("900", "1200.50"), or null if `raw` is not a
// usable amount: a positive amount with at most two decimals that the money rules accept.
function cleanAmount(raw) {
  if (typeof raw !== "string" && typeof raw !== "number") {
    return null;
  }
  const text = String(raw)
    .trim()
    .replace(/^(?:₹|rs\.?|inr)\s*/i, "")
    .replace(/[,\s]/g, "");
  try {
    return parseRupeesToPaise(text) > 0 ? text : null;
  } catch {
    return null;
  }
}

// The first word of a member's name ("dev" for "Dev Patel"), but only when it is a shorter way of
// saying the name and no other member's name starts with the same word; otherwise null.
function uniqueFirstName(member, members) {
  const full = lettersAndDigits(member.name);
  const first = full.split(" ")[0];
  const sharing = members.filter((other) => lettersAndDigits(other.name).split(" ")[0] === first);
  return first !== full && sharing.length === 1 ? first : null;
}

// The member that `name` means: a member's name (ignoring capitals and punctuation), the first word
// of a longer name when that is unambiguous, or "me" for the person asking. null if it is nobody
// the group has.
function findMember(name, members, meId) {
  if (typeof name !== "string") {
    return null;
  }
  const wanted = lettersAndDigits(name);
  if (MYSELF_WORDS.has(wanted)) {
    return members.find((member) => member.id === meId) ?? null;
  }
  return (
    members.find((member) => lettersAndDigits(member.name) === wanted) ??
    members.find((member) => uniqueFirstName(member, members) === wanted) ??
    null
  );
}

function inMemberOrder(members, ids) {
  return members.filter((member) => ids.has(member.id)).map((member) => member.id);
}

// The draft for a payment the model described (payer = who paid, recipient = who received it).
// A person that cannot be worked out is left empty (null) with a note; the form then asks for it.
function interpretPayment(answer, { members, meId }) {
  const notes = [];

  const amountText = cleanAmount(answer.amount);
  if (amountText === null) {
    notes.push("The amount could not be read: type it in.");
  }

  // The person named in `field` (answer.payer or answer.recipient) as a member id, or null.
  function party(field, whatTheyDid) {
    const name = typeof answer[field] === "string" ? answer[field].trim() : "";
    if (name === "") {
      if (field === "payer") {
        return meId; // nobody named as the payer: the person writing
      }
      notes.push(`It is not clear who ${whatTheyDid}: choose who.`);
      return null;
    }
    if (EVERYONE_WORDS.has(lettersAndDigits(name))) {
      notes.push(`It is not clear who ${whatTheyDid}: choose who.`);
      return null;
    }
    const member = findMember(name, members, meId);
    if (member === null) {
      notes.push(`"${name.slice(0, 40)}" is not in the group: choose who ${whatTheyDid}.`);
      return null;
    }
    return member.id;
  }

  const fromMemberId = party("payer", "paid");
  let toMemberId = party("recipient", "was paid");
  if (fromMemberId !== null && fromMemberId === toMemberId) {
    notes.push("A payment needs two different people: choose who was paid.");
    toMemberId = null;
  }

  return { kind: "payment", amountText: amountText ?? "", fromMemberId, toMemberId, notes, source: "model" };
}

// The draft for the model's `answer` (an object with kind, description, amount, payer, recipient,
// participants and category), or null if the answer is not an object at all. An answer whose
// kind is "payment" gives a payment draft; anything else gives an expense draft.
export function interpretDraft(answer, { members, meId }) {
  if (answer === null || typeof answer !== "object" || Array.isArray(answer)) {
    return null;
  }
  if (answer.kind === "payment") {
    return interpretPayment(answer, { members, meId });
  }
  const notes = [];

  const description = cleanDescription(answer.description);
  if (description === "") {
    notes.push("Add a description.");
  }

  const amountText = cleanAmount(answer.amount);
  if (amountText === null) {
    notes.push("The amount could not be read: type it in.");
  }

  let payerId = meId;
  const payerName = typeof answer.payer === "string" ? answer.payer.trim() : "";
  if (EVERYONE_WORDS.has(lettersAndDigits(payerName))) {
    // one person pays: "everyone" cannot be the payer, so it is the person writing, said plainly
    notes.push("It is not clear who paid: check the payer.");
  } else if (payerName !== "") {
    const payer = findMember(payerName, members, meId);
    payerId = payer === null ? null : payer.id;
    if (payer === null) {
      notes.push(`"${payerName.slice(0, 40)}" is not in the group: choose who paid.`);
    }
  }

  const sharing = new Set();
  let everyone = false;
  const named = Array.isArray(answer.participants) ? answer.participants.slice(0, 50) : [];
  for (const entry of named) {
    if (typeof entry === "string" && EVERYONE_WORDS.has(lettersAndDigits(entry))) {
      everyone = true;
      continue;
    }
    const member = findMember(entry, members, meId);
    if (member === null) {
      if (typeof entry === "string" && entry.trim() !== "") {
        notes.push(`"${entry.trim().slice(0, 40)}" is not in the group, so is not in the split.`);
      }
    } else {
      sharing.add(member.id);
    }
  }
  const participantIds = everyone || sharing.size === 0 ? members.map((member) => member.id) : inMemberOrder(members, sharing);

  const category = normalizeCategory(answer.category) ?? categoryByKeywords(description);

  return { kind: "expense", description, amountText: amountText ?? "", payerId, participantIds, category, notes, source: "model" };
}

// ----- payments, in plain rules -----

const PAYMENT_VERBS = "paid|gave|sent|returned|repaid|transferred";

function escapeForRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// A pattern (source text) that matches any way the sentence may name a person: a member's name, the
// first word of a longer name when that is unambiguous, or "me" / "I" / "myself". Longer first,
// so "Dev Patel" is tried before "Dev".
function personPattern(members) {
  const names = ["me", "i", "myself"];
  for (const member of members) {
    names.push(member.name);
    const first = uniqueFirstName(member, members);
    if (first !== null) {
      names.push(first);
    }
  }
  return names
    .sort((a, b) => b.length - a.length)
    .map(escapeForRegex)
    .join("|");
}

// Reads "Dhanush paid me 1000", "Bela paid me back 500", "I gave Dev 200", "paid Bela 300" as a
// payment between two members. Only when the sentence names both people (the person who paid
// may be left out: then it is the person writing) and the verb is followed directly by the person
// who got the money; "paid for dinner" or "Bela's share" are not payments. Returns the payment
// draft, or null if the sentence does not read like one.
function paymentFromSentence(text, { members, meId }) {
  if (meId === null) {
    return null;
  }
  const person = personPattern(members);
  const pattern = new RegExp(
    `^\\s*(?:(?<from>${person})\\s+)?(?:${PAYMENT_VERBS})\\s+(?<to>${person})(?![\\p{L}\\p{N}])(?!['\u2019]s\\b)`,
    "iu",
  );
  const match = pattern.exec(text);
  if (match === null) {
    return null;
  }
  const from = match.groups.from === undefined ? members.find((member) => member.id === meId) : findMember(match.groups.from, members, meId);
  const to = findMember(match.groups.to, members, meId);
  if (from === undefined || from === null || to === null || from.id === to.id) {
    return null;
  }

  const notes = ["Drafted without the AI model: check every field."];
  const amount = firstAmount(text);
  if (amount.amountText === null) {
    notes.push("The amount could not be read: type it in.");
  }
  return { kind: "payment", amountText: amount.amountText ?? "", fromMemberId: from.id, toMemberId: to.id, notes, source: "fallback" };
}

// The draft when no model answered: the first number in the sentence is the amount, the rest
// (without it) is the description, the people the sentence names (with the person asking) share
// it, and everybody does if it names nobody. Cruder than the model, and it says so.
export function fallbackDraft(text, { members, meId }) {
  const payment = paymentFromSentence(text, { members, meId });
  if (payment !== null) {
    return payment;
  }

  const notes = ["Drafted without the AI model: check every field."];

  const { amountText, rest } = firstAmount(text);
  if (amountText === null) {
    notes.push("The amount could not be read: type it in.");
  }

  const description = cleanDescription(rest.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")) || "Expense";

  const mentioned = new Set();
  for (const member of members) {
    const firstName = uniqueFirstName(member, members);
    for (const candidate of firstName === null ? [member.name] : [member.name, firstName]) {
      const name = candidate.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`(?<![\\p{L}\\p{N}])${name}(?![\\p{L}\\p{N}])`, "iu").test(text)) {
        mentioned.add(member.id);
      }
    }
  }
  if (mentioned.size > 0 && meId !== null) {
    mentioned.add(meId);
  }
  const participantIds = mentioned.size === 0 ? members.map((member) => member.id) : inMemberOrder(members, mentioned);

  return {
    description,
    kind: "expense",
    amountText: amountText ?? "",
    payerId: meId,
    participantIds,
    category: categoryByKeywords(description),
    notes,
    source: "fallback",
  };
}

// The first number in a sentence as an amount ("900", "1200.50"; amountText is null when there is
// none or it is not usable) and the sentence without that number.
function firstAmount(text) {
  const numberMatch = /(?:₹|\b(?:rs\.?|inr))?\s*(\d[\d,]*(?:\.\d{1,2})?)/i.exec(text);
  if (numberMatch === null) {
    return { amountText: null, rest: text };
  }
  return { amountText: cleanAmount(numberMatch[1]), rest: text.replace(numberMatch[0], " ") };
}
