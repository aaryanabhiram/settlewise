// What a member is asked to do by the suggested payments, in a few words each, so a balance
// card can say "owes the group ₹333.34" and also "→ pays Bela ₹333.34".
//
// payments: [{ fromMemberId, toMemberId, amountPaise }]  (the API's suggested payments)
// nameOf:   member id -> name

import { formatPaise } from "./money.js";

export function paymentLinesFor(memberId, payments, nameOf) {
  const lines = [];
  for (const payment of payments) {
    if (payment.fromMemberId === memberId) {
      lines.push(`Pays ${nameOf(payment.toMemberId)} ${formatPaise(payment.amountPaise)}`);
    }
    if (payment.toMemberId === memberId) {
      lines.push(`Gets ${formatPaise(payment.amountPaise)} from ${nameOf(payment.fromMemberId)}`);
    }
  }
  return lines;
}
