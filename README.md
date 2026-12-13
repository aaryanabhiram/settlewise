# Settlewise

A group-expense and settlement application for the MERN stack (MongoDB, Express, React, Node.js).

The project is being built from the inside out. The first pieces are the parts that must be exactly right: money arithmetic, the rules for dividing an expense between people, the calculation of who is owed what, and a short list of payments that settles everyone. On top of that sits the storage layer in MongoDB: groups and their members, expenses that keep their edit history, settlements, and balances worked out from what is stored. A JSON HTTP API (Express) exposes all of it, accounts decide who may see what, and a web client (React) lets people use it.

## Status

| Area | State |
|---|---|
| Money as integer paise: parsing, validation, formatting | Done |
| Equal split with deterministic remainder handling | Done |
| Exact (unequal) split with sum validation | Done |
| Net balances from expenses | Done |
| Debt simplification (greedy; not always the fewest payments) | Done |
| Groups and members stored in MongoDB | Done |
| Expenses with versioned edits and history, settlements, balances from stored data | Done |
| HTTP API (Express 5) with error mapping and runnable server | Done |
| React web client (groups, expenses with edit history and conflict handling, settlements, balances) | Done |
| Accounts: registration, login and logout, groups that belong to their members, access checks on every route | Done |
| Group lifecycle: leaving a group, the leader removing a member or adding one back, taking a group off one's list, deleting a group | Done |
| AI-assisted expense entry: a category suggested for each expense and "quick add" from a sentence, using an optional local language model (Ollama) with a plain-rule fallback | Done |
| Deployment: the server also serves the built web client, security headers, a request log, settings for a hosted database, proxy and language model, a deployment guide and an outside check (smoke test) | Done; deployed on free hosting (see [deployment](docs/deployment.md) for how and what its limits are) |
| Quick add understands a payment between two people ("Dev paid me 1000") and opens the payment form filled in | Done |

## Requirements

- Node.js 22 or newer. Developed and tested on Node.js 24.11.1 with npm 11.6.2; other versions have not been tested.
- Server dependencies: [Express](https://expressjs.com/) 5 (the HTTP layer) and [Mongoose](https://mongoosejs.com/) (the database layer), both at runtime (the optional language model is reached with Node's built-in `fetch`: no further package); [mongodb-memory-server](https://github.com/typegoose/mongodb-memory-server) for tests only.
- Client dependencies (in `client/`): [React](https://react.dev/) 19 at runtime; [Vite](https://vite.dev/), Vitest, jsdom and React Testing Library for building and testing.
- Versions are pinned exactly in each `package.json`, and each `package-lock.json` records every installed package. The client needs Node.js 22.13 or newer.
- The database tests start a real MongoDB server (version 7.0.14, pinned in `package.json`). `npm install` downloads that server once (the download is about 600 MB; the extracted server kept in the cache is about 60 MB) into `.cache/mongodb-binaries` in your home folder, where every project that uses it shares it. Set `MONGOMS_DOWNLOAD_DIR` to use another folder. No separate MongoDB installation is needed.

## Running the server

```bash
npm install
MONGODB_URI="mongodb://127.0.0.1:27017/expenses" npm start
```

This needs a MongoDB server to connect to. By default it listens on `http://127.0.0.1:3000` (this computer only); see [the API notes](docs/http-api.md) for `PORT`, `HOST`, the endpoints and the error format. Everything except `/health` and `/auth/...` needs a login: register (which also logs in), keep the session cookie, and send it with every request ([accounts and access](docs/accounts.md)).

```bash
curl -c cookies.txt -X POST http://127.0.0.1:3000/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email":"asha@example.com","displayName":"Asha","password":"a long enough password"}'

curl -b cookies.txt -X POST http://127.0.0.1:3000/groups \
  -H "Content-Type: application/json" \
  -d '{"name":"Goa trip","memberNames":["Bela"]}'
```

## Running the web client

With the server running as above, in a second terminal:

```bash
cd client
npm install
npm run dev
```

Then open <http://127.0.0.1:5173>. The development server passes API requests on to the server, so no extra settings are needed. See [the client notes](docs/client.md).

Category suggestions and quick add work without any setup, using plain rules. To let a language model do them, either run [Ollama](https://ollama.com) on your computer (`ollama pull qwen2.5:3b`, then start the server with `OLLAMA_URL=http://127.0.0.1:11434`) or use a hosted model through `AI_BASE_URL`, `AI_API_KEY` and `AI_MODEL` (see [suggestions](docs/suggestions.md)).

## Running it as one service

```bash
npm ci
npm run install:client
npm run build                       # writes client/dist
CLIENT_DIST=client/dist MONGODB_URI="mongodb://127.0.0.1:27017/expenses" npm start
```

The server then serves the web client and the API from one address (<http://127.0.0.1:3000>). [Deployment](docs/deployment.md) describes running it on the internet (hosting settings, the database, the proxy, security headers and an outside check, `npm run smoke`).

## Running the tests

```bash
npm install
npm test
```

This runs the server's tests with Node's built-in test runner (`node --test`). The client's tests are run separately:

```bash
cd client
npm install
npm test
```

The server's test run includes tests that run the client's API wrapper and form logic against the real server. The money, split, balance, simplification, configuration and request-parsing tests are pure and need no database. The storage and HTTP tests start their own throwaway MongoDB server and, for the HTTP tests, the real API on a free port.

## Using the code

```js
import { parseRupeesToPaise, formatPaise } from "./src/money.js";
import { splitEqually, splitByExact } from "./src/splits.js";
import { calculateNetBalances } from "./src/balances.js";
import { simplifyDebts } from "./src/simplify.js";
import { connectToDatabase, disconnectFromDatabase } from "./src/db/connection.js";
import { createGroup, getGroup, listGroups, addMember } from "./src/db/groupRepository.js";
import { createExpense, updateExpense, voidExpense } from "./src/db/expenseRepository.js";
import { recordSettlement } from "./src/db/settlementRepository.js";
import { getGroupBalances, getSuggestedPayments } from "./src/db/groupBalances.js";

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
// { id: "…", name: "Goa trip", members: [ { id: "…", name: "Asha", userId: null, left: false, ... }, ... ], createdBy: null, createdAt, updatedAt }
const withChirag = await addMember(group.id, "Chirag");
const [asha, bela, chirag] = withChirag.members.map((member) => member.id);

// An expense: Asha pays 90.00, shared equally by the three of them
const expense = await createExpense(group.id, {
  description: "Dinner",
  payerId: asha,
  totalPaise: 9000,
  shares: splitEqually(9000, [asha, bela, chirag]),
});                                                       // expense.version === 1

// Edits name the version they are based on; a stale version gives a "conflict" error
const edited = await updateExpense(expense.id, 1, {
  description: "Dinner and taxi",
  payerId: asha,
  totalPaise: 9600,
  shares: splitEqually(9600, [asha, bela, chirag]),
});                                                       // edited.version === 2, edited.history has version 1

await getGroupBalances(group.id);                         // [ { memberId: asha, balancePaise: 6400 }, ... ]
const payments = await getSuggestedPayments(group.id);    // who should pay whom to settle
for (const payment of payments) {
  await recordSettlement(group.id, payment);
}
await voidExpense(edited.id, 2);                          // removes it from the balances; it stays readable
await disconnectFromDatabase();
```

## Layout

```
src/money.js            parse, validate and format paise
src/splits.js           equal and exact splits
src/balances.js         net balance of each member from a list of expenses
src/simplify.js         payments that settle a set of net balances
src/names.js            rules for group and member names and expense descriptions
src/errors.js           the error type used by the storage layer
src/db/connection.js    open and close the MongoDB connection
src/db/ids.js           check that an id is 24 hexadecimal characters
src/db/groupModel.js    how a group and its members are stored
src/db/groupRepository.js  create, read, list groups; add members; mark a member as left, bring one back, take a group off a list
src/db/groupDeletion.js delete a group with its expenses and payments
src/db/expenseModel.js  how an expense and its history are stored
src/db/expenseRepository.js  create, read, list, edit and void expenses
src/db/settlementModel.js  how a settlement is stored
src/db/settlementRepository.js  record, list and void settlements
src/db/groupBalances.js balances and suggested payments from stored data
src/api/app.js          builds the Express application
src/api/routes.js       the endpoints
src/api/requestParsing.js  reading the JSON body and query parameters
src/api/errorHandling.js   turning errors into HTTP responses
src/api/authRoutes.js   register, log in, log out, who am I; identifying the caller
src/api/access.js       only members may use a group, its expenses and its settlements
src/api/sameOrigin.js   refusing requests that another website caused
src/auth/passwords.js   the rules for passwords, hashing (scrypt) and checking them
src/auth/cookies.js     the session cookie
src/auth/loginLimiter.js  slowing down password guessing
src/accounts.js        registering and checking logins
src/membership.js      adding people to a group by name or email
src/categories.js      the fixed list of expense categories
src/ai/                suggestions: the Ollama and hosted-model clients, the plain-rule fallback, reading a model's answer, a limit on requests
src/api/securityHeaders.js  the security headers on every response
src/api/staticFiles.js  serving the built web client
src/api/requestLog.js   one log line per request, without private details
scripts/                the outside check of a running address (smoke test)
render.yaml             the web service described for Render
src/memberRules.js     rules about who is in a group, who left it and who leads it
src/lifecycle.js       leaving a group, removing a member, bringing one back
src/emails.js          the rule for email addresses
src/db/userModel.js, src/db/userRepository.js  how accounts are stored
src/db/sessionModel.js, src/db/sessionRepository.js  how login sessions are stored
src/config.js          settings read from the environment
src/startServer.js     connect to the database and start listening
src/server.js          the program started by npm start
client/                the web client (its own package; see docs/client.md)
test/                   tests (node:test), a seeded random generator, a brute-force helper used to check payment counts, and helpers that start a test database and a test server
docs/                   design notes
```

Design notes: [money and splits](docs/money-and-splits.md) (accepted formats, remainder rule, limitations), [net balances](docs/net-balances.md) (sign convention, rules, why balances sum to zero, limitations), [debt simplification](docs/debt-simplification.md) (the greedy method, its guarantees and its limits), [groups and members](docs/persistence.md) (data model, rules, errors, the atomic add, limitations), [expenses, settlements and stored balances](docs/expenses-and-settlements.md) (versioned edits and history, voiding, settlements, how balances are derived, limitations), the [HTTP API](docs/http-api.md) (running it, endpoints, error format, limitations) the [web client](docs/client.md) (running it, what it does, how it is built, tests, limitations) [accounts and access](docs/accounts.md) (how registration, login, sessions and group access work, what is protected, limitations) and [leaving and deleting](docs/group-lifecycle.md) (the rules for leaving, removing and deleting, what is atomic, limitations) [suggestions](docs/suggestions.md) (categories and quick add: setting up the model, what is sent to it, what is trusted, limitations) and [deployment](docs/deployment.md) (running it on the internet: settings, database, proxy, headers, checks, limitations).
