// One expense in the list, with its actions: edit, see history, void.
//
// Editing and voiding both tell the API which version the user was looking at
// (`expense.version`). If somebody else changed the expense meanwhile, the API answers
// "conflict" and nothing is overwritten.

import { useState } from "react";
import { useApi } from "../ApiContext.js";
import { useAction } from "../hooks/useAction.js";
import { useLoad } from "../hooks/useLoad.js";
import { formatDateTime } from "../lib/dates.js";
import { describeEdits } from "../lib/edits.js";
import { formFromExpense } from "../lib/forms.js";
import { membersStillIn, namesOfMembersWhoLeft } from "../lib/members.js";
import { formatPaise } from "../lib/money.js";
import Avatar from "./Avatar.jsx";
import ConfirmButton from "./ConfirmButton.jsx";
import ErrorBanner from "./ErrorBanner.jsx";
import ExpenseForm from "./ExpenseForm.jsx";
import LoadState from "./LoadState.jsx";

function History({ expenseId, nameOf }) {
  const api = useApi();
  const load = useLoad(() => api.getExpense(expenseId), [api, expenseId]);
  return (
    <LoadState load={load}>
      {(expense) =>
        expense.history.length === 0 ? (
          <p className="hint">This expense has not been changed.</p>
        ) : (
          <ol className="history" aria-label="Earlier versions">
            {expense.history.map((old) => (
              <li key={old.version}>
                Version {old.version}: {old.description}, {formatPaise(old.totalPaise)}, paid by {nameOf(old.payerId)}
                {old.category && `, ${old.category}`} (replaced{" "}
                {formatDateTime(old.replacedAt)})
              </li>
            ))}
          </ol>
        )
      }
    </LoadState>
  );
}

export default function ExpenseItem({ expense, group, readOnly = false, refresh }) {
  const api = useApi();
  const voidAction = useAction();
  const [mode, setMode] = useState("view"); // "view" | "editing"
  const [showHistory, setShowHistory] = useState(false);

  const nameOf = (id) => group.members.find((member) => member.id === id)?.name ?? "someone";
  // a voided expense has its own tag; voiding also raises the version, so it is not counted as an edit
  const editedHint = expense.voided ? "" : describeEdits(expense.version);
  // an expense that names someone who left the group is frozen: the server refuses to change it
  const whoLeft = namesOfMembersWhoLeft(group, [expense.payerId, ...expense.shares.map((share) => share.memberId)]);
  const canChange = !readOnly && !expense.voided && whoLeft.length === 0;

  async function saveEdit(payload) {
    await api.updateExpense(expense.id, expense.version, payload);
    setMode("view");
    refresh();
  }

  async function voidIt() {
    const result = await voidAction.run(() => api.voidExpense(expense.id, expense.version));
    if (result.ok) refresh();
  }

  if (mode === "editing") {
    return (
      <li>
        <ExpenseForm
          members={membersStillIn(group)}
          initialForm={formFromExpense(expense, membersStillIn(group))}
          submitLabel="Save changes"
          onSubmit={saveEdit}
          onCancel={() => setMode("view")}
          onReload={() => {
            setMode("view");
            refresh();
          }}
        />
      </li>
    );
  }

  return (
    <li className={expense.voided ? "expense-card voided" : "expense-card"}>
      <Avatar id={expense.payerId} name={nameOf(expense.payerId)} />
      <div className="expense-body">
        <div className="expense-head">
          <strong className="expense-title">{expense.description}</strong>
          <span className="expense-amount">{formatPaise(expense.totalPaise)}</span>
        </div>
        <div className="hint">
          Paid by {nameOf(expense.payerId)}
          {expense.category && <span className="tag">{expense.category}</span>}
          {expense.voided && <span className="tag">voided</span>}
        </div>
        <div className="hint">
          {expense.shares.map((share) => `${nameOf(share.memberId)} ${formatPaise(share.amountPaise)}`).join(", ")}
          {editedHint && ` · ${editedHint}`}
        </div>
        {!expense.voided && whoLeft.length > 0 && (
          <div className="hint">Cannot be changed: {whoLeft.join(", ")} left the group.</div>
        )}
        <div className="actions">
          {canChange && (
            <button type="button" className="small" onClick={() => setMode("editing")}>
              Edit
            </button>
          )}
          <button type="button" className="small" onClick={() => setShowHistory(!showHistory)}>
            {showHistory ? "Hide history" : "History"}
          </button>
          {canChange && <ConfirmButton label="Void" confirmLabel="Yes, void it" onConfirm={voidIt} disabled={voidAction.busy} />}
        </div>
        <ErrorBanner error={voidAction.error} />
        {showHistory && <History expenseId={expense.id} nameOf={nameOf} />}
      </div>
    </li>
  );
}
