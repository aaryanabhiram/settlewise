// The first screen: the existing groups, and a form to start a new one.

import { useId, useState } from "react";
import { useApi } from "../ApiContext.js";
import { useSession } from "../SessionContext.js";
import { useAction } from "../hooks/useAction.js";
import { useLoad } from "../hooks/useLoad.js";
import { parseMemberNames } from "../lib/forms.js";
import { memberForUser, membersStillIn } from "../lib/members.js";
import { goTo, groupLink } from "../router.js";
import Avatar from "../components/Avatar.jsx";
import ErrorBanner from "../components/ErrorBanner.jsx";
import LoadState from "../components/LoadState.jsx";

function CreateGroupForm() {
  const api = useApi();
  const uid = useId();
  const [name, setName] = useState("");
  const [membersText, setMembersText] = useState("");
  const action = useAction();

  async function handleSubmit(event) {
    event.preventDefault();
    const result = await action.run(() => api.createGroup(name, parseMemberNames(membersText)));
    if (result.ok) {
      goTo(groupLink(result.value.id));
    }
  }

  return (
    <form onSubmit={handleSubmit} className="card" aria-label="Start a new group">
      <h3>Start a new group</h3>
      <div className="field">
        <label htmlFor={`${uid}-name`}>Group name</label>
        <input id={`${uid}-name`} value={name} onChange={(event) => setName(event.target.value)} maxLength={60} />
      </div>
      <div className="field">
        <label htmlFor={`${uid}-members`}>Members besides you (one per line, or separated by commas)</label>
        <textarea id={`${uid}-members`} value={membersText} rows={4} onChange={(event) => setMembersText(event.target.value)} />
        <span className="hint">You are added automatically. People who have an account can be added by email later.</span>
      </div>
      <ErrorBanner error={action.error} />
      <button type="submit" disabled={action.busy}>
        {action.busy ? "Creating…" : "Create group"}
      </button>
    </form>
  );
}

export default function GroupsPage() {
  const api = useApi();
  const { user } = useSession();
  const groups = useLoad(() => api.listGroups(), [api]);

  return (
    <section className="narrow-page">
      <h2>Your groups</h2>
      <p className="hint">Only the groups you are a member of are shown.</p>
      <LoadState load={groups}>
        {(list) =>
          list.length === 0 ? (
            <p className="hint">No groups yet. Start one below.</p>
          ) : (
            <ul className="group-cards" aria-label="Groups">
              {list.map((group) => (
                <li key={group.id} className="group-card">
                  <span className="avatar-row">
                    {membersStillIn(group).slice(0, 5).map((member) => (
                      <Avatar key={member.id} id={member.id} name={member.name} size="small" />
                    ))}
                  </span>
                  <a href={groupLink(group.id)} className="group-card-link">
                    {group.name}
                  </a>
                  {memberForUser(group, user)?.left && <span className="tag">you left</span>}
                  <span className="hint">{membersStillIn(group).map((member) => member.name).join(", ")}</span>
                </li>
              ))}
            </ul>
          )
        }
      </LoadState>
      <CreateGroupForm />
    </section>
  );
}
