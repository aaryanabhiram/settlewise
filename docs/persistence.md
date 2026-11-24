# Groups and members (MongoDB)

The money, split, balance and settlement code is pure: it knows nothing about storage. This layer stores **groups** and their **members** in MongoDB and hands the rest of the application plain objects. It is in `src/db/`, with the name rules in `src/names.js` and the error type in `src/errors.js`.

## Data model

One MongoDB collection, `groups`. One document per group, with the members embedded:

```js
{
  _id: ObjectId,
  name: "Goa trip",
  members: [ { _id: ObjectId, name: "Asha", nameKey: "asha", userId: ObjectId | null, leftAt: Date | null, hidden: Boolean }, ... ],
  createdBy: ObjectId | null,
  createdAt: Date,
  updatedAt: Date
}
```

**Why members are embedded.** A group is small and bounded (at most 50 members), and a member only means something inside its group. Keeping them in the group's document means a group and its members always change together in one write, and reading a group needs one query. The cost is that a member cannot be queried or reused on its own; that is not needed here.

**Member ids.** Each member gets its own `_id`. Outside this layer a member is identified by the 24-character hex string form of that id. That string is what `calculateNetBalances` and `simplifyDebts` receive as `memberId`.

**`nameKey`.** The lower-case form of the member's name. It exists so that "Asha" and "asha" count as the same name within one group.

`userId` is the account a member is (or `null`), `leftAt` is when a member left the group (or `null`), `hidden` is true once a member who left took the group off their own list, and `createdBy` is the account that created the group; see [accounts.md](accounts.md) and [group-lifecycle.md](group-lifecycle.md). Besides the default index on `_id` there is one on `members.userId`, for "the groups this account belongs to".

## The functions

All in `src/db/groupRepository.js`. All return plain objects (never Mongoose documents):

```js
{ id, name, members: [{ id, name, userId, left, leftAt, hidden }], createdBy, createdAt, updatedAt }
```

| Function | What it does |
|---|---|
| `createGroup(name, memberNames, creator = null)` | Validates, stores, returns the new group. 1 to 50 member names. With a `creator` (`{ id, displayName }`) the creator is the first member, linked to their account, and `memberNames` names the others (it may be empty or left out). |
| `getGroup(groupId)` | Returns one group. |
| `listGroups(limit = 20, memberUserId = null)` | Newest first. `limit` is a whole number from 1 to 100. With a `memberUserId` only the groups that account belongs to, leaving out those it took off its own list. |
| `addMember(groupId, name)` | Adds one member who is only a name and returns the updated group. |
| `addUserMember(groupId, user)` | Adds a registered user as a member linked to their account. |
| `markMemberLeft(groupId, memberId)` | Marks a member as having left (they leave, or the group's leader removes them). |
| `reactivateMember(groupId, memberId)` | Brings back a member who left, with the same id. |
| `hideGroupForUser(groupId, userId)` | Takes the group off the list of an account that has left it. |

The rules for who may leave, remove or bring back someone are in `src/lifecycle.js` ([group-lifecycle.md](group-lifecycle.md)); deleting a group with its expenses and payments is `deleteGroupAndRecords` in `src/db/groupDeletion.js`.

Connection helpers are in `src/db/connection.js` (`connectToDatabase(uri)`, `disconnectFromDatabase()`).

## Rules

**Names** (group and member): must be strings; leading and trailing spaces are removed; the result must be 1 to 60 characters (counted as JavaScript string units); no control characters (tab, newline, and so on). Capital letters are kept as typed. Inner spaces are kept.

**Member names** must be unique within a group, ignoring capital letters. The same name may appear in different groups. Group names need not be unique.

**Ids** must be text of exactly 24 hexadecimal characters (either case). Anything else, including a number, an `ObjectId` object or a Buffer, is rejected before the database is asked. The application boundary deals in text ids; the repository does its own check rather than relying on what a library accepts.

## Errors

Every failure of these functions is an `AppError` with a `code`:

| Code | Meaning | Examples |
|---|---|---|
| `invalid_input` | The input is unacceptable | bad name, bad id, bad limit, empty or duplicate member names in one `createGroup` call |
| `not_found` | The input is fine but names nothing stored | a well-formed group id that does not exist |
| `conflict` | The input clashes with what is stored | `addMember` with a name already in the group, or to a full group; `markMemberLeft` for a member who already left |

The code lets a later HTTP layer choose a status without reading messages. Messages are free text.

## Adding a member without a race

Checking "is this name free, and is there room?" in JavaScript and then writing would be wrong: two requests arriving at the same moment could both pass the check and both add the member. Instead `addMember` makes the checks part of the update itself:

```js
Group.findOneAndUpdate(
  { _id, "members.nameKey": { $ne: nameKey }, $expr: { $lt: [{ $size: "$members" }, 50] } },
  { $push: { members: { name, nameKey } } },
  { returnDocument: "after" }
)
```

MongoDB applies the filter and the push to a document as one atomic operation. If nothing matched, the function reads the group once more only to say *why* (not found, duplicate name, or full). That second read can be slightly out of date; it affects the error message, never what was stored.

Tests start many `addMember` calls at once and check that exactly one of ten same-name requests wins, and that exactly five of ten requests for the last five places succeed.

## How it is tested

Tests run against a real MongoDB server started for the test file by `mongodb-memory-server`, not a mock. The server version is pinned in `package.json` (`config.mongodbMemoryServer.version`). `npm install` downloads that server binary the first time (roughly 600 MB for the download, about 60 MB kept afterwards) into `.cache/mongodb-binaries` in the user's home folder, from where it is reused; `MONGOMS_DOWNLOAD_DIR` overrides the folder. Tests that do not use the database (money, splits, balances, simplification, name rules) need nothing downloaded.

## Known limitations

- Members cannot be renamed, and groups cannot be renamed. A member can leave or be removed only when settled up and then stays in the list marked as having left, because expenses and payments refer to members; a group can be deleted by its leader ([group-lifecycle.md](group-lifecycle.md)).
- The repository functions do not check who is calling: that is done one layer up, in `src/api/access.js` ([accounts.md](accounts.md)).
- `listGroups` returns the newest groups up to a limit; it has no paging offset.
- Names are compared with plain lower-casing, not full Unicode case folding or locale rules.
- No multi-document transactions are used; none are needed for what is stored so far.
- `createdAt` and `updatedAt` come from the application server's clock.
- Tested against MongoDB 7.0.14 and Mongoose 9.11.2 on Node.js 24.11.1 only.
