// Payments between members that have been recorded, and a form to record another.
// A settlement is never edited: a wrong one is voided.

import { useId, useState } from "react";
import { useApi } from "../ApiContext.js";
import { useAction } from "../hooks/useAction.js";
import { buildSettlementPayload, emptySettlementForm } from "../lib/forms.js";
import { formatPaise } from "../lib/money.js";
import ConfirmButton from "./ConfirmButton.jsx";
import ErrorBanner, { ProblemList } from "./ErrorBanner.jsx";

function SettlementForm({ group, onRecorded }) {
  const api = useApi();
  const uid = useId();
  const [form, setForm] = useState(emptySettlementForm(group.members));
  const [problems, setProblems] = useState([]);
  const action = useAction();

  async function handleSubmit(event) {
    event.preventDefault();
    const built = buildSettlementPayload(form, group.members);
    if (!built.ok) {
      setProblems(built.errors);
      return;
    }
    setProblems([]);
    const result = await action.run(() => api.recordSettlement(group.id, built.payload));
    if (result.ok) {
      setForm({ ...form, amountText: "" });
      onRecorded();
    }
  }

  const memberOptions = group.members.map((member) => (
    <option key={member.id} value={member.id}>
      {member.name}
    </option>
  ));

  return (
    <form onSubmit={handleSubmit} className="card" aria-label="Record a payment">
      <div className="field">
        <label htmlFor={`${uid}-from`}>From</label>
        <select id={`${uid}-from`} value={form.fromMemberId} onChange={(event) => setForm({ ...form, fromMemberId: event.target.value })}>
          {memberOptions}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${uid}-to`}>To</label>
        <select id={`${uid}-to`} value={form.toMemberId} onChange={(event) => setForm({ ...form, toMemberId: event.target.value })}>
          {memberOptions}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${uid}-amount`}>Amount paid (₹)</label>
        <input id={`${uid}-amount`} value={form.amountText} inputMode="decimal" onChange={(event) => setForm({ ...form, amountText: event.target.value })} />
      </div>
      <ProblemList problems={problems} />
      <ErrorBanner error={action.error} />
      <button type="submit" disabled={action.busy}>
        {action.busy ? "Saving…" : "Record payment"}
      </button>
    </form>
  );
}

export default function SettlementsPanel({ group, settlements, refresh }) {
  const api = useApi();
  const voidAction = useAction();
  const nameOf = (id) => group.members.find((member) => member.id === id)?.name ?? "someone";

  async function voidSettlement(settlement) {
    const result = await voidAction.run(() => api.voidSettlement(settlement.id));
    if (result.ok) refresh();
  }

  return (
    <section aria-labelledby="settlements-heading">
      <h3 id="settlements-heading">Payments made</h3>
      <SettlementForm group={group} onRecorded={refresh} />
      <ErrorBanner error={voidAction.error} />
      {settlements.length === 0 ? (
        <p className="hint">No payments recorded yet.</p>
      ) : (
        <ul className="list" aria-label="Recorded payments">
          {settlements.map((settlement) => (
            <li key={settlement.id}>
              {nameOf(settlement.fromMemberId)} paid {nameOf(settlement.toMemberId)} {formatPaise(settlement.amountPaise)}{" "}
              <span className="hint">({new Date(settlement.createdAt).toLocaleDateString()})</span>{" "}
              <ConfirmButton label="Void" confirmLabel="Yes, void it" onConfirm={() => voidSettlement(settlement)} disabled={voidAction.busy} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
