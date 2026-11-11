// Who is owed what, and the payments that would settle the group.
// "Record" turns a suggested payment into a settlement.

import { useApi } from "../ApiContext.js";
import { useAction } from "../hooks/useAction.js";
import { describeBalance, formatPaise } from "../lib/money.js";
import ErrorBanner from "./ErrorBanner.jsx";

export default function BalancesPanel({ group, balances, payments, refresh }) {
  const api = useApi();
  const action = useAction();

  const nameOf = (id) => group.members.find((member) => member.id === id)?.name ?? "someone";

  async function recordPayment(payment) {
    const result = await action.run(() => api.recordSettlement(group.id, payment));
    if (result.ok) refresh();
  }

  return (
    <section aria-labelledby="balances-heading">
      <h3 id="balances-heading">Balances</h3>
      <ul className="list" aria-label="Balances">
        {balances.map((entry) => {
          const described = describeBalance(entry.balancePaise);
          return (
            <li key={entry.memberId} className={described.kind}>
              {nameOf(entry.memberId)} {described.text}
            </li>
          );
        })}
      </ul>

      <h4>Suggested payments</h4>
      <ErrorBanner error={action.error} />
      {payments.length === 0 ? (
        <p className="hint">Everyone is settled.</p>
      ) : (
        <ul className="list" aria-label="Suggested payments">
          {payments.map((payment) => (
            <li key={`${payment.fromMemberId}-${payment.toMemberId}`}>
              {nameOf(payment.fromMemberId)} pays {nameOf(payment.toMemberId)} {formatPaise(payment.amountPaise)}{" "}
              <button type="button" disabled={action.busy} onClick={() => recordPayment(payment)}>
                Record this payment
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
