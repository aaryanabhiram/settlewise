// One group: balances and suggested payments, expenses, recorded payments, members.
//
// Everything on the screen comes from one load (five requests sent together). After any
// change the whole screen is loaded again, so all the numbers always agree with each other.

import { useState } from "react";
import { useApi } from "../ApiContext.js";
import { useSession } from "../SessionContext.js";
import { useLoad } from "../hooks/useLoad.js";
import { isLeaderOf, memberForUser, membersStillIn } from "../lib/members.js";
import { HOME_LINK } from "../router.js";
import BalancesPanel from "../components/BalancesPanel.jsx";
import ExpensesPanel from "../components/ExpensesPanel.jsx";
import GroupActions from "../components/GroupActions.jsx";
import LoadState from "../components/LoadState.jsx";
import MembersPanel from "../components/MembersPanel.jsx";
import SettlementsPanel from "../components/SettlementsPanel.jsx";

// The most the API returns in one list.
const LIST_LIMIT = 200;

async function loadGroupScreen(api, groupId, showVoided) {
  const [group, balances, payments, expenses, settlements] = await Promise.all([
    api.getGroup(groupId),
    api.getBalances(groupId),
    api.getSuggestedPayments(groupId),
    api.listExpenses(groupId, { limit: LIST_LIMIT, includeVoided: showVoided }),
    api.listSettlements(groupId, { limit: LIST_LIMIT }),
  ]);
  return { group, balances, payments, expenses, settlements };
}

export default function GroupPage({ groupId }) {
  const api = useApi();
  const { user } = useSession();
  const [showVoided, setShowVoided] = useState(false);
  const screen = useLoad(() => loadGroupScreen(api, groupId, showVoided), [api, groupId, showVoided]);

  return (
    <section>
      <p>
        <a href={HOME_LINK} className="back-link">
          ← All groups
        </a>
      </p>
      <LoadState load={screen}>
        {({ group, balances, payments, expenses, settlements }) => {
          const me = memberForUser(group, user);
          const leader = isLeaderOf(group, user);
          const readOnly = me !== null && me.left; // someone who left can read the group but not change it
          const stillIn = membersStillIn(group).length;
          return (
            <div>
              <div className="group-header">
                <h2>{group.name}</h2>
                <p className="hint">
                  {stillIn} {stillIn === 1 ? "member" : "members"}
                </p>
                <GroupActions group={group} me={me} leader={leader} refresh={screen.reload} />
              </div>
              <div className="dashboard">
                <div className="dashboard-main">
                  <BalancesPanel group={group} balances={balances} payments={payments} readOnly={readOnly} refresh={screen.reload} />
                  <ExpensesPanel
                    group={group}
                    expenses={expenses}
                    showVoided={showVoided}
                    onShowVoidedChange={setShowVoided}
                    readOnly={readOnly}
                    refresh={screen.reload}
                  />
                </div>
                <div className="dashboard-side">
                  <SettlementsPanel group={group} settlements={settlements} readOnly={readOnly} refresh={screen.reload} />
                  <MembersPanel group={group} leader={leader} readOnly={readOnly} refresh={screen.reload} />
                </div>
              </div>
            </div>
          );
        }}
      </LoadState>
    </section>
  );
}
