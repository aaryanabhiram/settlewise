// The expenses of a group: the list, a form to add one, and "Quick add", which fills that form
// from a sentence (or, when the sentence is a payment between two people, the payment form).

import { useState } from "react";
import { useApi } from "../ApiContext.js";
import { emptyExpenseForm, formFromDraft, formFromPaymentDraft } from "../lib/forms.js";
import { membersStillIn } from "../lib/members.js";
import ExpenseForm from "./ExpenseForm.jsx";
import ExpenseItem from "./ExpenseItem.jsx";
import QuickAdd from "./QuickAdd.jsx";
import { SettlementForm } from "./SettlementsPanel.jsx";

// What the person is told about a draft: where it came from and what the code could not use.
function DraftNotice({ draft }) {
  return (
    <div className="notice" role="note">
      {draft.source === "model" && <p>Drafted by the AI model from your sentence. Check every field before {draft.kind === "payment" ? "recording" : "adding"}.</p>}
      {draft.kind === "payment" && <p>This reads as a payment from one person to another, not a shared expense.</p>}
      {draft.notes.length > 0 && (
        <ul>
          {draft.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function ExpensesPanel({ group, expenses, showVoided, onShowVoidedChange, readOnly = false, refresh }) {
  const api = useApi();
  // null while the add form is closed; otherwise { initialForm, draft, key }: `draft` is the API's
  // draft when the form was opened by Quick add (else null), and a new `key` starts a fresh form.
  const [adding, setAdding] = useState(null);
  // null, or { draft, initialForm, key } while the payment form is open from a payment draft.
  const [paying, setPaying] = useState(null);
  const stillIn = membersStillIn(group);

  function openForm(initialForm, draft) {
    setPaying(null);
    setAdding({ initialForm, draft, key: (adding === null ? 0 : adding.key) + 1 });
  }

  // A drafted sentence opens the form that fits it; any form that was open is replaced.
  function openDraft(draft) {
    if (draft.kind === "payment") {
      setAdding(null);
      setPaying({ draft, initialForm: formFromPaymentDraft(draft, stillIn), key: (paying === null ? 0 : paying.key) + 1 });
    } else {
      openForm(formFromDraft(draft, stillIn), draft);
    }
  }

  function paymentRecorded() {
    setPaying(null);
    refresh();
  }

  async function addExpense(payload) {
    await api.createExpense(group.id, payload);
    setAdding(null);
    refresh();
  }

  return (
    <section className="panel" aria-labelledby="expenses-heading">
      <h3 id="expenses-heading">Expenses</h3>

      {!readOnly && <QuickAdd group={group} onDraft={openDraft} />}

      {paying !== null && (
        <div>
          <DraftNotice draft={paying.draft} />
          <SettlementForm key={paying.key} group={group} initialForm={paying.initialForm} onRecorded={paymentRecorded} onCancel={() => setPaying(null)} />
        </div>
      )}

      {adding !== null ? (
        <div>
          {adding.draft !== null && <DraftNotice draft={adding.draft} />}
          <ExpenseForm
            key={adding.key}
            members={stillIn}
            initialForm={adding.initialForm}
            submitLabel="Add expense"
            onSubmit={addExpense}
            onCancel={() => setAdding(null)}
            suggestCategory={adding.draft === null ? (description) => api.suggestCategory(group.id, description) : undefined}
          />
        </div>
      ) : (
        !readOnly && paying === null && (
          <button type="button" className="primary" onClick={() => openForm(emptyExpenseForm(stillIn), null)}>
            Add an expense
          </button>
        )
      )}

      <label className="show-voided">
        <input type="checkbox" checked={showVoided} onChange={(event) => onShowVoidedChange(event.target.checked)} />
        Show voided expenses
      </label>

      {expenses.length === 0 ? (
        <p className="hint">No expenses yet.</p>
      ) : (
        <ul className="list">
          {expenses.map((expense) => (
            <ExpenseItem key={expense.id} expense={expense} group={group} readOnly={readOnly} refresh={refresh} />
          ))}
        </ul>
      )}
    </section>
  );
}
