# Settlewise

A group-expense and settlement application for the MERN stack (MongoDB, Express, React, Node.js).

The project is being built from the inside out. The first pieces are the parts that must be exactly right: money arithmetic, the rules for dividing an expense between people, the calculation of who is owed what, and a short list of payments that settles everyone. On top of that sits the first storage layer: groups and their members in MongoDB. There is no HTTP server or user interface yet.

## Status

| Area | State |
|---|---|
| Money as integer paise: parsing, validation, formatting | Done |
| Equal split with deterministic remainder handling | Done |
| Exact (unequal) split with sum validation | Done |
| Net balances from expenses | Done |
| Debt simplification (greedy; not always the fewest payments) | Done |
| Groups and members stored in MongoDB | Done |
| Expenses and settlements stored in MongoDB, API | Not started |
| React client | Not started |
| AI-assisted expense categorization | Not started |
| Deployment | Not started |

## Requirements

- Node.js 22 or newer. Developed and tested on Node.js 24.11.1 with npm 11.6.2; other versions have not been tested.
- Dependencies: [Mongoose](https://mongoosejs.com/) (runtime) and [mongodb-memory-server](https://github.com/typegoose/mongodb-memory-server) (tests only).
- The database tests start a real MongoDB server (version 7.0.14, pinned in `package.json`). `npm install` downloads that server once (the download is about 600 MB; the extracted server kept in the cache is about 60 MB) into `.cache/mongodb-binaries` in your home folder, where every project that uses it shares it. Set `MONGOMS_DOWNLOAD_DIR` to use another folder. No separate MongoDB installation is needed.

## Running the tests

```bash
npm install
npm test
```

This uses Node's built-in test runner (`node --test`). The money, split, balance and simplification tests are pure and need no database.

## Using the code

```js
import { parseRupeesToPaise, formatPaise } from "./src/money.js";
import { splitEqually, splitByExact } from "./src/splits.js";
import { calculateNetBalances } from "./src/balances.js";
import { simplifyDebts } from "./src/simplify.js";
import { connectToDatabase, disconnectFromDatabase } from "./src/db/connection.js";
import { createGroup, getGroup, listGroups, addMember } from "./src/db/groupRepository.js";

const total = parseRupeesToPaise("90.00");               // 9000
const shares = splitEqually(total, ["alice", "bob", "charlie"]);
// [ { memberId: "alice",   amountPaise: 3000 },
//   { memberId: "bob",     amountPaise: 3000 },
//   { memberId: "charlie", amountPaise: 3000 } ]

calculateNetBalances(
  ["alice", "bob", "charlie"],
  [{ payerId: "alice", totalPaise: total, shares }]
);
// [ { memberId: "alice",   balancePaise:  6000 },    positive: is owed money
//   { memberId: "bob",     balancePaise: -3000 },    negative: owes money
//   { memberId: "charlie", balancePaise: -3000 } ]

simplifyDebts([
  { memberId: "alice", balancePaise: 6000 },
  { memberId: "bob", balancePaise: -3000 },
  { memberId: "charlie", balancePaise: -3000 },
]);
// [ { fromMemberId: "bob",     toMemberId: "alice", amountPaise: 3000 },
//   { fromMemberId: "charlie", toMemberId: "alice", amountPaise: 3000 } ]

splitByExact(1000, [
  { memberId: "alice", amountPaise: 700 },
  { memberId: "bob", amountPaise: 300 },
]);

formatPaise(1250);                                       // "₹12.50"

// Storage (needs a running MongoDB; the tests start one automatically)
await connectToDatabase("mongodb://127.0.0.1:27017/expenses");
const group = await createGroup("Goa trip", ["Asha", "Bela"]);
// { id: "…", name: "Goa trip", members: [ { id: "…", name: "Asha" }, ... ], createdAt, updatedAt }
await addMember(group.id, "Chirag");
await disconnectFromDatabase();
```

## Layout

```
src/money.js            parse, validate and format paise
src/splits.js           equal and exact splits
src/balances.js         net balance of each member from a list of expenses
src/simplify.js         payments that settle a set of net balances
src/names.js            rules for group and member names
src/errors.js           the error type used by the storage layer
src/db/connection.js    open and close the MongoDB connection
src/db/groupModel.js    how a group and its members are stored
src/db/groupRepository.js  create, read, list groups; add members
test/                   tests (node:test), a seeded random generator, and a brute-force helper used to check payment counts
docs/                   design notes
```

Design notes: [money and splits](docs/money-and-splits.md) (accepted formats, remainder rule, limitations), [net balances](docs/net-balances.md) (sign convention, rules, why balances sum to zero, limitations), [debt simplification](docs/debt-simplification.md) (the greedy method, its guarantees and its limits) and [groups and members](docs/persistence.md) (data model, rules, errors, the atomic add, limitations).
