# Leaving, removing and deleting

A group is not forever. People leave, a group can remove someone who is no longer part of it, and a group can be deleted. This note describes the rules, what the screens do, what is atomic and what is not, and what is missing. The endpoints themselves are in [http-api.md](http-api.md); who may open a group at all is in [accounts.md](accounts.md).

## The ideas

- **Someone who leaves stays in the group's list of members**, marked as having left. The expenses and payments they took part in still name them, and the history only makes sense if it still can. Their member `id` never changes.
- **The leader** is the account that created the group (`createdBy`). The leader can remove members, bring them back and delete the group. Everyone else is an ordinary member. A group created without an account has no leader.
- **Only a settled-up member can leave or be removed.** Settled up means a balance of exactly zero: nobody owes them and they owe nobody. A member who owes ₹45.00 cannot walk away from that; the message says how much and asks for the payments to be recorded first.
- **The record of someone who left is frozen.** Nothing new may involve them (as payer, participant, payer of a payment or its receiver), and an existing expense or payment that names them can no longer be edited or voided. Changing it would change the balance they left with. The leader can bring the person back, and then all of this works again.

## Who may do what

| Action | Who | Condition | Result |
|---|---|---|---|
| Leave (`POST /groups/{id}/leave`) | a member who is still in the group, **not the leader** | balance is zero | the member is marked as having left; they can still read the group |
| Remove (`POST /groups/{id}/members/{memberId}/remove`) | the leader | the member is not the leader, has not left, and has a balance of zero | the same, for that member (a person with an account or only a name) |
| Add back (`POST /groups/{id}/members/{memberId}/add-back`) | the leader | the member has left | the same member (same `id`) is in the group again; if they had taken the group off their list it shows up again |
| Take the group off my list (`POST /groups/{id}/hide`) | a member who has left | none | the group is no longer listed for that person and cannot be opened by them; everybody else keeps it |
| Delete the group (`DELETE /groups/{id}`) | the leader | none | the group, its expenses and its payments are gone for everybody |

The leader cannot leave and cannot be removed: a group always has its leader, and leadership cannot be handed over. A leader who is finished with a group deletes it.

**What someone who left can do.** Read: the group, its balances, suggested payments, expenses (with history) and payments, and see it in their list. Not do: add an expense, a payment or a member, and edit or void anything (the answer is `403`, "you have left this group, so you can read it but not change it"). Their screen shows the group in read-only form with a note and a button to take it off their list.

**Adding someone by name or email who left** is a `409` that says they left and that the person who created the group can add them back. They are not added a second time under the same name, so one person has one `id` in a group.

## Deleting a group

Deleting is permanent and cannot be undone; the screen asks first. The group document is deleted in one atomic step that also checks that the caller created it. After that nobody can reach the group, and its expenses and payments are removed. If the server stopped between those two steps, those records would stay in the database with no group to reach them: wasted space, nothing visible. (Doing both as one MongoDB transaction would need a replica set, which a single plain server is not.)

## What is atomic and what is not

- **Each change to a member is one atomic update on the group document**, with the state it expects in the filter: "this member has not left yet", "this member has left", "this member has not hidden the group". When two requests arrive together, MongoDB lets exactly one of them match. A member who leaves while the leader removes them gets one success and one `409` (tested with simultaneous requests).
- **The balance check is not part of that update.** To leave, the server works out the member's balance from the expenses and payments (stored in other collections), and only then marks the member. An expense recorded in the very moment between those two steps could give someone a balance after they left. The state is still valid (balances still add up to zero, nothing is lost) and the leader can bring the person back to settle it; but the "settled up" rule is a check, not a lock. The same holds for the rule that nothing new may involve someone who left: an expense that was checked just before the member left can be saved just after.
- **Access checks read first and then act**, as before: a request that arrives while the caller is being removed may still be served once.

## Where it lives

- `src/memberRules.js`: the pure rules (who is the member for an account, who is the leader, refusing records that name someone who left).
- `src/lifecycle.js`: leaving, removing and adding back, including the settled-up check.
- `src/db/groupRepository.js`: the atomic updates (`markMemberLeft`, `reactivateMember`, `hideGroupForUser`) and the list of an account's groups, which leaves out groups it took off its list.
- `src/db/groupDeletion.js`: deleting a group with its records.
- `src/api/access.js` and `src/api/routes.js`: reading needs membership; changing needs a member who is still in the group.
- `src/db/expenseRepository.js` and `src/db/settlementRepository.js`: refusing records that name someone who left.
- In the client: `lib/members.js`, `components/GroupActions.jsx` and the changes in the members, balances, expenses and payments panels (see [client.md](client.md)).

A group member is stored as `{ _id, name, nameKey, userId, leftAt, hidden }`; `leftAt` is `null` while the member is in the group. Groups stored before these fields existed read as "nobody has left, nobody hid it".

## How it is tested

Real MongoDB and real HTTP, as in the rest of the project: every rule above has a test that tries to break it (a stranger, an ordinary member, the leader acting on themself, a member who left trying to change things, a forged request from another website, simultaneous requests), including that nothing changed after a refusal. The rules that are checks rather than locks are tested by creating the awkward state directly. Passing tests show that these checks work in the cases tried, not that no other case breaks them.

## Known limitations

- **No handing over of leadership**, and the leader cannot leave. A group whose leader has lost interest can only be deleted.
- **A deleted group cannot be recovered**, and there is no archive.
- **A member who leaves still counts towards the limit of 50 members**, and their name stays reserved (nobody else can be added under it).
- **The settled-up rule is a check, not a lock** (see above), and an unsettled member can be stuck until the payments are recorded; there is no way to write a balance off.
- **No notices**: nobody is told that they were removed, or that someone left; they see it the next time they load the group.
- **Leaving and being removed look the same** afterwards; the group does not record who removed whom.
- **The fact that someone took a group off their list is visible** to other members (as `hidden` on that member).
- **A group deleted by its leader disappears for everybody** without them being asked.
