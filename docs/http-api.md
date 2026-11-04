# HTTP API

A JSON API over the group, expense and settlement code described in [persistence.md](persistence.md) and [expenses-and-settlements.md](expenses-and-settlements.md). It is built with Express 5 and lives in `src/api/`. The handlers contain no business rules: each one reads the request, calls one repository function and sends the result. All validation and all rules are in those functions.

## Running it

```bash
npm install
MONGODB_URI="mongodb://127.0.0.1:27017/expenses" npm start
```

| Variable | Meaning |
|---|---|
| `MONGODB_URI` | Required. MongoDB connection string. |
| `PORT` | Optional, 1 to 65535. Default 3000. |
| `HOST` | Optional. Address to listen on. Default `127.0.0.1`, which accepts connections from this computer only. There is no login, so listening on every interface (`HOST=0.0.0.0`) should be a deliberate choice. |

The process exits with code 1 and a message if the settings are missing or invalid. On SIGINT (Ctrl+C) or SIGTERM it stops accepting connections, closes the database connection and exits; the shutdown function itself is tested, the signal handlers that call it are not.

## Conventions

- Requests with a body must be sent as `Content-Type: application/json`, and the body must be a JSON object. Bodies over 100 kB are refused.
- **Money is a whole number of paise** (`9000` is ₹90.00), always a JSON integer, never a decimal.
- **Ids** are 24-character hexadecimal strings. Members are identified by their `id` within the group.
- Dates are ISO 8601 text in UTC.
- Lists come inside an object (`{ "groups": [...] }`) so that fields can be added later.
- Responses are never cached (`Cache-Control: no-store`).
- Unknown properties in a request body are ignored.

## Errors

Every error has the same shape:

```json
{ "error": { "code": "conflict", "message": "the expense is at version 2, but version 1 was expected; reload it and try again" } }
```

| Status | `code` | When |
|---|---|---|
| 400 | `invalid_input` | The request is unacceptable: bad id, bad value, a missing or invalid body, a bad query parameter. |
| 404 | `not_found` | A well-formed id that matches nothing, or a path that is not a route. |
| 409 | `conflict` | The request is fine but clashes with what is stored: a stale `expectedVersion`, a duplicate member name, a voided expense, a full group. |
| 413 | `payload_too_large` | Body over 100 kB. |
| 415 | `unsupported_media_type` | Body declared in a charset other than UTF-8. |
| 500 | `internal_error` | Something failed on the server. The message is always `internal server error`; the details are written to the server log only. |

`message` is text for people. Programs should rely on `code` and the status.

## Endpoints

### Health

| Method and path | Response |
|---|---|
| `GET /health` | `200 {"status":"ok"}` while the database connection is open, otherwise `503 {"status":"unavailable"}`. |

### Groups and members

| Method and path | Body | Success |
|---|---|---|
| `POST /groups` | `{ "name": "Goa trip", "memberNames": ["Asha", "Bela"] }` | `201`, the group, `Location: /groups/{id}` |
| `GET /groups?limit=20` | | `200 { "groups": [...] }`, newest first, `limit` 1 to 100 |
| `GET /groups/{groupId}` | | `200`, the group |
| `POST /groups/{groupId}/members` | `{ "name": "Chirag" }` | `201`, the updated group |

A group is `{ id, name, members: [{ id, name }], createdAt, updatedAt }`.

### Expenses

| Method and path | Body | Success |
|---|---|---|
| `POST /groups/{groupId}/expenses` | expense content (below) | `201`, the expense, `Location: /expenses/{id}` |
| `GET /groups/{groupId}/expenses?limit=50&includeVoided=false` | | `200 { "expenses": [...] }`, newest first, no history; `limit` 1 to 200 |
| `GET /expenses/{expenseId}` | | `200`, the expense with its `history` |
| `PUT /expenses/{expenseId}` | expense content plus `expectedVersion` | `200`, the updated expense |
| `POST /expenses/{expenseId}/void` | `{ "expectedVersion": 2 }` | `200`, the voided expense |

Expense content: `{ "description": "Dinner", "payerId": "{memberId}", "totalPaise": 9000, "shares": [{ "memberId": "{memberId}", "amountPaise": 3000 }, ...] }`. The shares must add up to `totalPaise`, which must be above zero, and every member must belong to the group.

An expense in a response also has `groupId`, `version`, `voided`, `voidedAt`, `createdAt`, `updatedAt` and (where noted) `history`, the earlier versions oldest first.

**Editing safely.** `PUT` and `void` must say which version the client was looking at. If the stored version has moved on, the answer is `409` and nothing is changed; the client should reload the expense and decide again. Ten edits sent at once from the same version result in exactly one `200` and nine `409`.

### Settlements

| Method and path | Body | Success |
|---|---|---|
| `POST /groups/{groupId}/settlements` | `{ "fromMemberId": "...", "toMemberId": "...", "amountPaise": 2500 }` | `201`, the settlement, `Location: /settlements/{id}` |
| `GET /groups/{groupId}/settlements?limit=50&includeVoided=false` | | `200 { "settlements": [...] }`, newest first |
| `POST /settlements/{settlementId}/void` | none needed | `200`, the voided settlement |

Settlements are never edited; a mistaken one is voided and, if needed, recorded again correctly.

### Balances

| Method and path | Success |
|---|---|
| `GET /groups/{groupId}/balances` | `200 { "balances": [{ "memberId", "balancePaise" }] }` in the group's member order. Positive: the member is owed money. Negative: the member owes money. |
| `GET /groups/{groupId}/suggested-payments` | `200 { "payments": [{ "fromMemberId", "toMemberId", "amountPaise" }] }`, the payments that would settle the group (see [debt-simplification.md](debt-simplification.md); not always the fewest possible). |

Nothing about balances is stored; each request works them out from the group's current, non-voided expenses and settlements.

## Query parameters

`limit` must be a whole number (digits only); whether it is in range is checked by the function behind the route. `includeVoided` must be `true` or `false`. Repeating a parameter, or any other value, is a `400`.

## Known limitations

- **No authentication or authorisation.** Anyone who can reach the server can read and change every group. This is why the default is to listen on this computer only.
- No CORS headers, no HTTPS, no rate limiting, and no request logging. A browser client on another origin, a public deployment, or limits on abuse each need a further decision.
- Body decoding is done by Express's JSON reader, which accepts any `utf-*` charset name; other charsets get `415`.
- A request with an empty body sent as `application/json` is read as `{}` and then fails the field checks with `400`.
- Lists have a `limit` but no paging offset.
- Writes are not retried by the server; clients that time out cannot tell whether a `POST` happened.
- Tested with Express 5.2.1, Mongoose 9.11.2 and MongoDB 7.0.14 on Node.js 24.11.1 only.
