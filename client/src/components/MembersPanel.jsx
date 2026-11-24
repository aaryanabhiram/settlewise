// The members of a group, and a form to add one more: either by name (someone who does not use
// the application) or by email address (someone who has registered, so the group appears in their list).
//
// Members who left the group stay in the list, marked "(left)". The group's leader can remove a
// member and add them back.

import { useId, useState } from "react";
import { useApi } from "../ApiContext.js";
import { useSession } from "../SessionContext.js";
import { useAction } from "../hooks/useAction.js";
import Avatar from "./Avatar.jsx";
import ConfirmButton from "./ConfirmButton.jsx";
import ErrorBanner from "./ErrorBanner.jsx";

function AddMemberForm({ group, refresh }) {
  const api = useApi();
  const uid = useId();
  const [mode, setMode] = useState("name"); // "name" | "email"
  const [text, setText] = useState("");
  const action = useAction();

  const byEmail = mode === "email";

  async function handleSubmit(event) {
    event.preventDefault();
    const result = await action.run(() => (byEmail ? api.addMemberByEmail(group.id, text) : api.addMember(group.id, text)));
    if (result.ok) {
      setText("");
      refresh();
    }
  }

  function chooseMode(newMode) {
    setMode(newMode);
    setText("");
  }

  return (
    <div>
      <div className="mode-switch" role="group" aria-label="How to add someone">
        <button type="button" className="small" aria-pressed={!byEmail} onClick={() => chooseMode("name")}>
          By name
        </button>
        <button type="button" className="small" aria-pressed={byEmail} onClick={() => chooseMode("email")}>
          By email
        </button>
      </div>
      <p className="hint">
        {byEmail
          ? "For someone who has registered: the group then shows up in their own list."
          : "For someone who does not use the app: they are in the group's expenses, but cannot open it."}
      </p>
      <form onSubmit={handleSubmit} className="inline-form" aria-label="Add a member">
        <label htmlFor={`${uid}-name`}>{byEmail ? "Their email" : "New member"}</label>
        <input
          id={`${uid}-name`}
          type={byEmail ? "email" : "text"}
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={byEmail ? 254 : 60}
        />
        <button type="submit" disabled={action.busy || text.trim() === ""}>
          Add member
        </button>
      </form>
      <ErrorBanner error={action.error} />
    </div>
  );
}

// `leader`: the user created the group, so they can remove members and add them back.
// `readOnly`: the user left the group, so they can only look.
export default function MembersPanel({ group, leader = false, readOnly = false, refresh }) {
  const api = useApi();
  const { user } = useSession();
  const action = useAction(); // removing and adding back

  async function changeMember(task) {
    const result = await action.run(task);
    if (result.ok) refresh();
  }

  return (
    <section className="panel" aria-labelledby="members-heading">
      <h3 id="members-heading">Members</h3>
      <ul className="chips" aria-label="Members">
        {group.members.map((member) => {
          const isYou = user !== null && member.userId === user.id;
          return (
            <li key={member.id} className={member.left ? "chip left" : "chip"}>
              <Avatar id={member.id} name={member.name} size="small" />
              {member.name}
              {isYou && <span className="hint"> (you)</span>}
              {member.left && <span className="hint"> (left)</span>}
              {leader && !readOnly && !isYou && !member.left && (
                <ConfirmButton
                  label="Remove"
                  accessibleName={`Remove ${member.name}`}
                  confirmLabel="Yes, remove"
                  onConfirm={() => changeMember(() => api.removeMember(group.id, member.id))}
                  disabled={action.busy}
                />
              )}
              {leader && member.left && (
                <button
                  type="button"
                  className="small"
                  aria-label={`Add back ${member.name}`}
                  disabled={action.busy}
                  onClick={() => changeMember(() => api.addBackMember(group.id, member.id))}
                >
                  Add back
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <ErrorBanner error={action.error} />
      {!readOnly && <AddMemberForm group={group} refresh={refresh} />}
    </section>
  );
}
