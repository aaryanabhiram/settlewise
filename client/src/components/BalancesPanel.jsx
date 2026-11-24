// Who is owed what (one card per member), and the payments that would settle the group.
// "Record" turns a suggested payment into a settlement.

import { useApi } from "../ApiContext.js";
import { useAction } from "../hooks/useAction.js";
import { balancesToShow } from "../lib/members.js";
import { describeBalance, formatPaise } from "../lib/money.js";
import { paymentLinesFor } from "../lib/payments.js";
import Avatar from "./Avatar.jsx";
import ErrorBanner from "./ErrorBanner.jsx";

export default function BalancesPanel({ group, balances, payments, readOnly = false, refresh }) {
  const api = useApi();
  const action = useAction();

  const nameOf = (id) => group.members.find((member) => member.id === id)?.name ?? "someone";

  async function recordPayment(payment) {
    const result = await action.run(() => api.recordSettlement(group.id, payment));
    if (result.ok) refresh();
  }

  return (
    <section className="panel" aria-labelledby="balances-heading">
      <h3 id="balances-heading">Balances</h3>
      <p className="hint">
        A balance is each person's position with the whole group, after every expense and payment. The suggested
        payments below settle everyone.
      </p>
      <ul className="member-cards" aria-label="Balances">
        {balancesToShow(group, balances).map((entry) => {
          const described = describeBalance(entry.balancePaise);
          return (
            <li key={entry.memberId} className={`member-card ${described.kind}`}>
              <Avatar id={entry.memberId} name={nameOf(entry.memberId)} />
              <div className="member-card-body">
                <strong className="member-name">{nameOf(entry.memberId)}</strong>
                <span className="balance-text">{described.text}</span>
                {paymentLinesFor(entry.memberId, payments, nameOf).map((line) => (
                  <span key={line} className="hint">
                    {line}
                  </span>
                ))}
              </div>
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
            <li key={`${payment.fromMemberId}-${payment.toMemberId}`} className="payment-row">
              <Avatar id={payment.fromMemberId} name={nameOf(payment.fromMemberId)} size="small" />
              <span className="payment-text">
                {nameOf(payment.fromMemberId)} pays {nameOf(payment.toMemberId)} {formatPaise(payment.amountPaise)}
              </span>
              {!readOnly && (
                <button type="button" className="small" disabled={action.busy} onClick={() => recordPayment(payment)}>
                  Record this payment
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
