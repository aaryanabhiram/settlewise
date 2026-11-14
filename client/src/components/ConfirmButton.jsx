// A button for something that cannot be undone. The first click only asks "Sure?";
// the action happens when the user confirms.

import { useState } from "react";

export default function ConfirmButton({ label, confirmLabel = "Yes", onConfirm, disabled = false }) {
  const [asking, setAsking] = useState(false);

  if (!asking) {
    return (
      <button type="button" className="danger" disabled={disabled} onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  }
  return (
    <span className="confirm" role="group" aria-label={`Confirm: ${label}`}>
      Sure?{" "}
      <button
        type="button"
        className="danger"
        disabled={disabled}
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        {confirmLabel}
      </button>{" "}
      <button type="button" onClick={() => setAsking(false)}>
        No
      </button>
    </span>
  );
}
