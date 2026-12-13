// "Quick add": the person types one sentence ("dinner 900 with Bela, Dev paid", or "Dev paid me
// 1000") and gets the expense form, or for a payment between two people the payment form, filled
// in as a draft. Nothing is saved here; the draft only opens a form, which the person checks and
// submits as usual.

import { useId, useState } from "react";
import { useApi } from "../ApiContext.js";
import { useAction } from "../hooks/useAction.js";
import ErrorBanner from "./ErrorBanner.jsx";

const MAX_SENTENCE_LENGTH = 300; // the same limit as the API's

// `onDraft(draft)` is called with the draft the API made for the sentence.
export default function QuickAdd({ group, onDraft }) {
  const api = useApi();
  const uid = useId();
  const [text, setText] = useState("");
  const action = useAction();

  async function handleSubmit(event) {
    event.preventDefault();
    const result = await action.run(() => api.draftExpense(group.id, text.trim()));
    if (result.ok) {
      setText("");
      onDraft(result.value);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="inline-form quick-add" aria-label="Quick add">
      <label htmlFor={`${uid}-sentence`}>Describe an expense or a payment in a sentence</label>
      <input
        id={`${uid}-sentence`}
        value={text}
        placeholder="e.g. dinner 900 with Bela, Dev paid"
        maxLength={MAX_SENTENCE_LENGTH}
        onChange={(event) => setText(event.target.value)}
      />
      <button type="submit" disabled={action.busy || text.trim() === ""}>
        {action.busy ? "Drafting…" : "Draft it"}
      </button>
      <ErrorBanner error={action.error} />
    </form>
  );
}
