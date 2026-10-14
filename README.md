# Settlewise

A group-expense and settlement application for the MERN stack (MongoDB, Express, React, Node.js).

The project is being built from the inside out. The first piece is the part that must be exactly right: money arithmetic and the rules for dividing an expense between people. It has no server, database or user interface yet.

## Status

| Area | State |
|---|---|
| Money as integer paise: parsing, validation, formatting | Done |
| Equal split with deterministic remainder handling | Done |
| Exact (unequal) split with sum validation | Done |
| Net balances, debt simplification | Not started |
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

const total = parseRupeesToPaise("100.00");              // 10000
splitEqually(total, ["asha", "bela", "chirag"]);
// [ { memberId: "asha",   amountPaise: 3334 },
//   { memberId: "bela",   amountPaise: 3333 },
//   { memberId: "chirag", amountPaise: 3333 } ]

splitByExact(1000, [
  { memberId: "asha", amountPaise: 700 },
  { memberId: "bela", amountPaise: 300 },
]);

formatPaise(1250);                                       // "₹12.50"
```

## Layout

```
src/money.js     parse, validate and format paise
src/splits.js    equal and exact splits
test/            tests (node:test), plus a small seeded random generator
docs/            design notes
```

See [docs/money-and-splits.md](docs/money-and-splits.md) for the accepted formats, the remainder rule, the error behaviour and the known limitations.
