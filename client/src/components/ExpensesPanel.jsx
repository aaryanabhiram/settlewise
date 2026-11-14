// The expenses of a group: the list, and a form to add one.

import { useState } from "react";
import { useApi } from "../ApiContext.js";
import { emptyExpenseForm } from "../lib/forms.js";
import ExpenseForm from "./ExpenseForm.jsx";
import ExpenseItem from "./ExpenseItem.jsx";

export default function ExpensesPanel({ group, expenses, showVoided, onShowVoidedChange, refresh }) {
  const api = useApi();
  const [adding, setAdding] = useState(false);

  async function addExpense(payload) {
    await api.createExpense(group.id, payload);
    setAdding(false);
    refresh();
  }

  return (
    <section className="panel" aria-labelledby="expenses-heading">
      <h3 id="expenses-heading">Expenses</h3>

      {adding ? (
        <ExpenseForm
          members={group.members}
          initialForm={emptyExpenseForm(group.members)}
          submitLabel="Add expense"
          onSubmit={addExpense}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <button type="button" className="primary" onClick={() => setAdding(true)}>
          Add an expense
        </button>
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
            <ExpenseItem key={expense.id} expense={expense} group={group} refresh={refresh} />
          ))}
        </ul>
      )}
    </section>
  );
}
