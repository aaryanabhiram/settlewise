// The members of a group, and a form to add one more.

import { useId, useState } from "react";
import { useApi } from "../ApiContext.js";
import { useAction } from "../hooks/useAction.js";
import Avatar from "./Avatar.jsx";
import ErrorBanner from "./ErrorBanner.jsx";

export default function MembersPanel({ group, refresh }) {
  const api = useApi();
  const uid = useId();
  const [name, setName] = useState("");
  const action = useAction();

  async function handleSubmit(event) {
    event.preventDefault();
    const result = await action.run(() => api.addMember(group.id, name));
    if (result.ok) {
      setName("");
      refresh();
    }
  }

  return (
    <section className="panel" aria-labelledby="members-heading">
      <h3 id="members-heading">Members</h3>
      <ul className="chips" aria-label="Members">
        {group.members.map((member) => (
          <li key={member.id} className="chip">
            <Avatar id={member.id} name={member.name} size="small" />
            {member.name}
          </li>
        ))}
      </ul>
      <form onSubmit={handleSubmit} className="inline-form" aria-label="Add a member">
        <label htmlFor={`${uid}-name`}>New member</label>
        <input id={`${uid}-name`} value={name} onChange={(event) => setName(event.target.value)} maxLength={60} />
        <button type="submit" disabled={action.busy || name.trim() === ""}>
          Add member
        </button>
      </form>
      <ErrorBanner error={action.error} />
    </section>
  );
}
