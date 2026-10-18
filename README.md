# Settlewise

A group-expense and settlement application for the MERN stack (MongoDB, Express, React, Node.js).

The project is being built from the inside out. The first pieces are the parts that must be exactly right: money arithmetic, the rules for dividing an expense between people, the calculation of who is owed what, and a short list of payments that settles everyone. There is no server, database or user interface yet.

## Status

| Area | State |
|---|---|
| Money as integer paise: parsing, validation, formatting | Done |
| Equal split with deterministic remainder handling | Done |
| Exact (unequal) split with sum validation | Done |
| Net balances from expenses | Done |
| Debt simplification (greedy; not always the fewest payments) | Done |
| Groups, expenses, settlements, API, database | Not started |
| React client | Not started |
| AI-assisted expense categorization | Not started |
| Deployment | Not started |

## Requirements

- Node.js 22 or newer. Developed and tested on Node.js 24.11.1 with npm 11.6.2; other versions have not been tested.
- No runtime or development dependencies.

## Running the tests

```bash
npm test
```

This uses Node's built-in test runner (`node --test`).

## Using the code

```js
import { parseRupeesToPaise, formatPaise } from "./src/money.js";
import { splitEqually, splitByExact } from "./src/splits.js";
import { calculateNetBalances } from "./src/balances.js";
import { simplifyDebts } from "./src/simplify.js";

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
```

## Layout

```
src/money.js      parse, validate and format paise
src/splits.js     equal and exact splits
src/balances.js   net balance of each member from a list of expenses
src/simplify.js   payments that settle a set of net balances
test/             tests (node:test), a small seeded random generator, and a brute-force helper used to check payment counts
docs/             design notes
```

Design notes: [money and splits](docs/money-and-splits.md) (accepted formats, remainder rule, limitations), [net balances](docs/net-balances.md) (sign convention, rules, why balances sum to zero, limitations) and [debt simplification](docs/debt-simplification.md) (the greedy method, its guarantees and its limits).
