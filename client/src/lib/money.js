// Money in the browser. The rules are the server's own: the same two files are imported
// here, so what the form accepts is exactly what the API's code accepts.
//
// Amounts are whole paise (integers) everywhere except in text the user types or reads.

import { parseRupeesToPaise, formatPaise } from "../../../src/money.js";

export { formatPaise };

export const AMOUNT_HELP = "Enter an amount in rupees, like 12 or 12.50 (at most two decimals).";

// "12.50" -> { ok: true, paise: 1250 }; anything else -> { ok: false, message }.
export function parseAmountText(text) {
  try {
    return { ok: true, paise: parseRupeesToPaise(text.trim()) };
  } catch {
    return { ok: false, message: AMOUNT_HELP };
  }
}

// 1250 -> "12.50" (what a user would type back into an amount field).
export function paiseToAmountText(paise) {
  return formatPaise(paise).slice("₹".length);
}

// How to say a member's balance in words: positive = is owed, negative = owes. A balance is
// a person's net position with the whole group, not a debt to one person, so the words say
// "the group".
export function describeBalance(balancePaise) {
  if (balancePaise > 0) {
    return { kind: "owed", text: `is owed ${formatPaise(balancePaise)} by the group` };
  }
  if (balancePaise < 0) {
    return { kind: "owes", text: `owes the group ${formatPaise(-balancePaise)}` };
  }
  return { kind: "settled", text: "is settled" };
}
