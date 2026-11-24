// What a member can do with the group as a whole: leave it, or (for its leader) delete it; and for
// someone who has left, take it off their own list.

import { useApi } from "../ApiContext.js";
import { useAction } from "../hooks/useAction.js";
import { HOME_LINK, goTo } from "../router.js";
import ConfirmButton from "./ConfirmButton.jsx";
import ErrorBanner from "./ErrorBanner.jsx";

// `me` is the logged-in user's member of this group (null if the user is not linked to one).
export default function GroupActions({ group, me, leader, refresh }) {
  const api = useApi();
  const action = useAction();

  async function leave() {
    const result = await action.run(() => api.leaveGroup(group.id));
    if (result.ok) refresh();
  }

  async function deleteGroup() {
    const result = await action.run(() => api.deleteGroup(group.id));
    if (result.ok) goTo(HOME_LINK);
  }

  async function takeOffMyList() {
    const result = await action.run(() => api.hideGroup(group.id));
    if (result.ok) goTo(HOME_LINK);
  }

  if (me === null) {
    return null;
  }

  return (
    <div className="group-actions">
      {me.left ? (
        <div className="notice">
          <p>You left this group. You can still read it, but not change it.</p>
          <p className="hint">Taking it off your list does not affect the others: they keep the group.</p>
          <ConfirmButton label="Remove from my list" confirmLabel="Yes, remove it" onConfirm={takeOffMyList} disabled={action.busy} />
        </div>
      ) : leader ? (
        <div>
          <ConfirmButton label="Delete group" confirmLabel="Yes, delete for everyone" onConfirm={deleteGroup} disabled={action.busy} />
          <p className="hint">Deletes the group with all its expenses and payments, for everybody. It cannot be undone.</p>
        </div>
      ) : (
        <div>
          <ConfirmButton label="Leave group" confirmLabel="Yes, leave" onConfirm={leave} disabled={action.busy} />
          <p className="hint">You can leave once you are settled up.</p>
        </div>
      )}
      <ErrorBanner error={action.error} />
    </div>
  );
}
