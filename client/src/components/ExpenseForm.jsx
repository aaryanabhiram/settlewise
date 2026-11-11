// The form for adding or editing an expense. It keeps what the user typed in `form`,
// checks it with buildExpensePayload (lib/forms.js), and hands the result to `onSubmit`.
// If saving fails, the API's message is shown; for a "conflict" (somebody else changed
// the expense first) there is also a button to load the latest version.

import { useId, useState } from "react";
import { useAction } from "../hooks/useAction.js";
import { buildExpensePayload, previewEqualShares, allocationSummary } from "../lib/forms.js";
import { formatPaise } from "../lib/money.js";
import ErrorBanner, { ProblemList } from "./ErrorBanner.jsx";

export default function ExpenseForm({ members, initialForm, submitLabel, onSubmit, onCancel, onReload }) {
  const uid = useId();
  const [form, setForm] = useState(initialForm);
  const [problems, setProblems] = useState([]);
  const action = useAction();

  const nameOf = (id) => members.find((member) => member.id === id).name;

  function update(changes) {
    setForm({ ...form, ...changes });
  }

  function toggleParticipant(id) {
    const chosen = form.participantIds.includes(id);
    update({ participantIds: chosen ? form.participantIds.filter((other) => other !== id) : [...form.participantIds, id] });
  }

  function setExactAmount(id, text) {
    update({ exactAmountTexts: { ...form.exactAmountTexts, [id]: text } });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const built = buildExpensePayload(form, members);
    if (!built.ok) {
      setProblems(built.errors);
      return;
    }
    setProblems([]);
    await action.run(() => onSubmit(built.payload));
  }

  const equalShares = form.splitMode === "equal" ? previewEqualShares(form, members) : null;
  const allocation = form.splitMode === "exact" ? allocationSummary(form, members) : null;

  return (
    <form onSubmit={handleSubmit} className="card" aria-label={submitLabel}>
      <div className="field">
        <label htmlFor={`${uid}-description`}>Description</label>
        <input id={`${uid}-description`} value={form.description} onChange={(event) => update({ description: event.target.value })} maxLength={100} />
      </div>

      <div className="field">
        <label htmlFor={`${uid}-amount`}>Amount (₹)</label>
        <input id={`${uid}-amount`} value={form.amountText} inputMode="decimal" placeholder="e.g. 450.00" onChange={(event) => update({ amountText: event.target.value })} />
      </div>

      <div className="field">
        <label htmlFor={`${uid}-payer`}>Paid by</label>
        <select id={`${uid}-payer`} value={form.payerId} onChange={(event) => update({ payerId: event.target.value })}>
          {members.map((member) => (
            <option key={member.id} value={member.id}>
              {member.name}
            </option>
          ))}
        </select>
      </div>

      <fieldset>
        <legend>Shared between</legend>
        {members.map((member) => (
          <label key={member.id} className="inline">
            <input type="checkbox" checked={form.participantIds.includes(member.id)} onChange={() => toggleParticipant(member.id)} />
            {member.name}
          </label>
        ))}
      </fieldset>

      <fieldset>
        <legend>Split</legend>
        <label className="inline">
          <input type="radio" name={`${uid}-split`} checked={form.splitMode === "equal"} onChange={() => update({ splitMode: "equal" })} />
          Equally
        </label>
        <label className="inline">
          <input type="radio" name={`${uid}-split`} checked={form.splitMode === "exact"} onChange={() => update({ splitMode: "exact" })} />
          By exact amounts
        </label>
      </fieldset>

      {equalShares !== null && (
        <p className="hint">
          Each share: {equalShares.map((share) => `${nameOf(share.memberId)} ${formatPaise(share.amountPaise)}`).join(", ")}
          . (Any odd paise go to the first people in the list.)
        </p>
      )}

      {form.splitMode === "exact" && (
        <div>
          {members
            .filter((member) => form.participantIds.includes(member.id))
            .map((member) => (
              <div className="field" key={member.id}>
                <label htmlFor={`${uid}-exact-${member.id}`}>{member.name}’s share (₹)</label>
                <input
                  id={`${uid}-exact-${member.id}`}
                  value={form.exactAmountTexts[member.id] ?? ""}
                  inputMode="decimal"
                  onChange={(event) => setExactAmount(member.id, event.target.value)}
                />
              </div>
            ))}
          {allocation !== null && (
            <p className="hint" aria-live="polite">
              Given out: {formatPaise(allocation.allocatedPaise)} of {formatPaise(allocation.totalPaise)}
            </p>
          )}
        </div>
      )}

      <ProblemList problems={problems} />
      <ErrorBanner error={action.error} />
      {action.error && action.error.code === "conflict" && onReload && (
        <button type="button" onClick={onReload}>
          Load the latest version
        </button>
      )}

      <div className="actions">
        <button type="submit" disabled={action.busy}>
          {action.busy ? "Saving…" : submitLabel}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
