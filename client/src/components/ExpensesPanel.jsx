// The expenses of a group: the list, a form to add one, and "Quick add", which fills that form
// from a sentence.

import { useState } from "react";
import { useApi } from "../ApiContext.js";
import { emptyExpenseForm, formFromDraft } from "../lib/forms.js";
import { membersStillIn } from "../lib/members.js";
import ExpenseForm from "./ExpenseForm.jsx";
import ExpenseItem from "./ExpenseItem.jsx";
import QuickAdd from "./QuickAdd.jsx";

// What the person is told about a draft: where it came from and what the code could not use.
function DraftNotice({ draft }) {
  return (
    <div className="notice" role="note">
      {draft.source === "model" && <p>Drafted by the AI model from your sentence. Check every field before adding.</p>}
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
  const stillIn = membersStillIn(group);

  function openForm(initialForm, draft) {
    setAdding({ initialForm, draft, key: (adding === null ? 0 : adding.key) + 1 });
  }

  async function addExpense(payload) {
    await api.createExpense(group.id, payload);
    setAdding(null);
    refresh();
  }

  return (
    <section className="panel" aria-labelledby="expenses-heading">
      <h3 id="expenses-heading">Expenses</h3>

      {!readOnly && <QuickAdd group={group} onDraft={(draft) => openForm(formFromDraft(draft, stillIn), draft)} />}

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
        !readOnly && (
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
