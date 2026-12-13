// The payment history: payments between members that have been recorded, and a form to
// record another. A settlement is never edited: a wrong one is voided.

import { useId, useState } from "react";
import { useApi } from "../ApiContext.js";
import { useAction } from "../hooks/useAction.js";
import { buildSettlementPayload, emptySettlementForm } from "../lib/forms.js";
import { formatDate } from "../lib/dates.js";
import { membersStillIn, namesOfMembersWhoLeft } from "../lib/members.js";
import { formatPaise } from "../lib/money.js";
import Avatar from "./Avatar.jsx";
import ConfirmButton from "./ConfirmButton.jsx";
import ErrorBanner, { ProblemList } from "./ErrorBanner.jsx";

// The form for recording one payment. `initialForm` fills it in (a payment drafted from a sentence);
// without it the form starts as usual. A select whose value is empty shows "Choose…", so a person
// the draft could not work out is never silently replaced by the first member of the list.
export function SettlementForm({ group, initialForm, onRecorded, onCancel }) {
  const api = useApi();
  const uid = useId();
  const members = membersStillIn(group);
  const [form, setForm] = useState(initialForm ?? emptySettlementForm(members));
  const [problems, setProblems] = useState([]);
  const action = useAction();

  async function handleSubmit(event) {
    event.preventDefault();
    const built = buildSettlementPayload(form, members);
    if (!built.ok) {
      setProblems(built.errors);
      return;
    }
    setProblems([]);
    const result = await action.run(() => api.recordSettlement(group.id, built.payload));
    if (result.ok) {
      onRecorded();
    }
  }

  const memberOptions = (value) => [
    value === "" ? (
      <option key="choose" value="" disabled>
        Choose…
      </option>
    ) : null,
    ...members.map((member) => (
      <option key={member.id} value={member.id}>
        {member.name}
      </option>
    )),
  ];

  return (
    <form onSubmit={handleSubmit} className="card" aria-label="Record a payment">
      <div className="field">
        <label htmlFor={`${uid}-from`}>From</label>
        <select id={`${uid}-from`} value={form.fromMemberId} onChange={(event) => setForm({ ...form, fromMemberId: event.target.value })}>
          {memberOptions(form.fromMemberId)}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${uid}-to`}>To</label>
        <select id={`${uid}-to`} value={form.toMemberId} onChange={(event) => setForm({ ...form, toMemberId: event.target.value })}>
          {memberOptions(form.toMemberId)}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${uid}-amount`}>Amount paid (₹)</label>
        <input id={`${uid}-amount`} value={form.amountText} inputMode="decimal" onChange={(event) => setForm({ ...form, amountText: event.target.value })} />
      </div>
      <ProblemList problems={problems} />
      <ErrorBanner error={action.error} />
      <div className="actions">
        <button type="submit" disabled={action.busy}>
          {action.busy ? "Saving…" : "Record payment"}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export default function SettlementsPanel({ group, settlements, readOnly = false, refresh }) {
  const api = useApi();
  const voidAction = useAction();
  const [adding, setAdding] = useState(false);
  const nameOf = (id) => group.members.find((member) => member.id === id)?.name ?? "someone";

  async function voidSettlement(settlement) {
    const result = await voidAction.run(() => api.voidSettlement(settlement.id));
    if (result.ok) refresh();
  }

  function recorded() {
    setAdding(false);
    refresh();
  }

  return (
    <section className="panel" aria-labelledby="settlements-heading">
      <h3 id="settlements-heading">Payment history</h3>
      {adding ? (
        <SettlementForm group={group} onRecorded={recorded} onCancel={() => setAdding(false)} />
      ) : (
        !readOnly && (
          <button type="button" className="primary" onClick={() => setAdding(true)}>
            Record a payment
          </button>
        )
      )}
      <ErrorBanner error={voidAction.error} />
      {settlements.length === 0 ? (
        <p className="hint">No payments recorded yet.</p>
      ) : (
        <ul className="list" aria-label="Recorded payments">
          {settlements.map((settlement) => (
            <li key={settlement.id} className="history-row">
              <Avatar id={settlement.fromMemberId} name={nameOf(settlement.fromMemberId)} size="small" />
              <div className="history-body">
                <span>
                  {nameOf(settlement.fromMemberId)} paid {nameOf(settlement.toMemberId)} {formatPaise(settlement.amountPaise)}
                </span>
                <span className="hint">{formatDate(settlement.createdAt)}</span>
              </div>
              {!readOnly && namesOfMembersWhoLeft(group, [settlement.fromMemberId, settlement.toMemberId]).length === 0 && (
                <ConfirmButton label="Void" confirmLabel="Yes, void it" onConfirm={() => voidSettlement(settlement)} disabled={voidAction.busy} />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
