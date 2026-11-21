// The members of a group, and a form to add one more: either by name (someone who does not use
// the application) or by email address (someone who has registered, so the group appears in their list).

import { useId, useState } from "react";
import { useApi } from "../ApiContext.js";
import { useSession } from "../SessionContext.js";
import { useAction } from "../hooks/useAction.js";
import Avatar from "./Avatar.jsx";
import ErrorBanner from "./ErrorBanner.jsx";

export default function MembersPanel({ group, refresh }) {
  const api = useApi();
  const { user } = useSession();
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
    <section className="panel" aria-labelledby="members-heading">
      <h3 id="members-heading">Members</h3>
      <ul className="chips" aria-label="Members">
        {group.members.map((member) => (
          <li key={member.id} className="chip">
            <Avatar id={member.id} name={member.name} size="small" />
            {member.name}
            {user !== null && member.userId === user.id && <span className="hint"> (you)</span>}
          </li>
        ))}
      </ul>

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
    </section>
  );
}
