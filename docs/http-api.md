# HTTP API

A JSON API over the group, expense and settlement code described in [persistence.md](persistence.md) and [expenses-and-settlements.md](expenses-and-settlements.md). It is built with Express 5 and lives in `src/api/`. The handlers contain no business rules: each one reads the request, checks that the caller may touch what it names, calls one repository function and sends the result. All validation and all rules are in those functions. Who the caller is comes from a login; see [accounts.md](accounts.md) for how accounts, sessions and access work.

## Running it

```bash
npm install
MONGODB_URI="mongodb://127.0.0.1:27017/expenses" npm start
```

| Variable | Meaning |
|---|---|
| `MONGODB_URI` | Required. MongoDB connection string. |
| `PORT` | Optional, 1 to 65535. Default 3000. |
| `HOST` | Optional. Address to listen on. Default `127.0.0.1`, which accepts connections from this computer only. Listening on every interface (`HOST=0.0.0.0`) should be a deliberate choice: logins work, but they are only protected if the traffic travels over HTTPS (see `COOKIE_SECURE`). |
| `COOKIE_SECURE` | Optional, `true` or `false`. Default `false`. Set it to `true` when the application is served over HTTPS: the login cookie is then marked `Secure`, so browsers never send it over plain HTTP. |
| `OLLAMA_URL`, `OLLAMA_MODEL`, `OLLAMA_TIMEOUT_MS` | Optional. A language model on this computer behind the suggestions; see [suggestions.md](suggestions.md). Without a model plain rules answer. |
| `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL`, `AI_JSON_MODE`, `AI_TIMEOUT_MS`, `AI_MAX_TOKENS`, `AI_REASONING_EFFORT` | Optional. A hosted language model instead of Ollama; see [suggestions.md](suggestions.md). |
| `TRUST_PROXY` | Optional, 0 to 5. How many proxies stand in front of the server. Default 0. See [deployment.md](deployment.md). |
| `LOG_ADDRESSES` | Optional, `true` or `false`. Default `false`. Adds the caller's address to each request-log line, to check `TRUST_PROXY` (see [deployment.md](deployment.md)). |
| `CLIENT_DIST` | Optional. The folder of the built web client (`client/dist`); when set, the server serves it from the same address as the API. |

The process exits with code 1 and a message if the settings are missing or invalid. On SIGINT (Ctrl+C) or SIGTERM it stops accepting connections, closes the database connection and exits; the shutdown function itself is tested, the signal handlers that call it are not.

## Conventions

- Requests with a body must be sent as `Content-Type: application/json`, and the body must be a JSON object. Bodies over 100 kB are refused.
- **Money is a whole number of paise** (`9000` is ₹90.00), always a JSON integer, never a decimal.
- **Ids** are 24-character hexadecimal strings. Members are identified by their `id` within the group.
- Dates are ISO 8601 text in UTC.
- Lists come inside an object (`{ "groups": [...] }`) so that fields can be added later.
- Responses are never cached (`Cache-Control: no-store`).
- **Everything except `/health` and the `/auth/...` routes needs a login**: the browser (or client) must send the session cookie that `/auth/register` or `/auth/login` set. Without one the answer is `401`, whatever the path.
- Unknown properties in a request body are ignored.

## Errors

Every error has the same shape:

```json
{ "error": { "code": "conflict", "message": "the expense is at version 2, but version 1 was expected; reload it and try again" } }
```

| Status | `code` | When |
|---|---|---|
| 400 | `invalid_input` | The request is unacceptable: bad id, bad value, a missing or invalid body, a bad query parameter. |
| 401 | `unauthenticated` | Not logged in (or, for `/auth/login`, the email or password is wrong). |
| 403 | `forbidden` | A request that changes something and names another website as its origin (see "Accounts and login"); a member who left the group trying to change it; something only the group's leader may do (removing a member, adding one back, deleting the group); the leader trying to leave or be removed. |
| 404 | `not_found` | A well-formed id that matches nothing **or that belongs to a group the caller is not a member of** (the two cannot be told apart), or a path that is not a route. |
| 409 | `conflict` | The request is fine but clashes with what is stored: a stale `expectedVersion`, a duplicate member name, a voided expense, a full group, a member who is not settled up or who already left, an expense or payment that names someone who left. |
| 413 | `payload_too_large` | Body over 100 kB. |
| 429 | `rate_limited` | Too many failed logins for this email address from this caller, or too many suggestion requests from this user; the `Retry-After` header says how many seconds to wait. |
| 415 | `unsupported_media_type` | Body declared in a charset other than UTF-8. |
| 500 | `internal_error` | Something failed on the server. The message is always `internal server error`; the details are written to the server log only. |

`message` is text for people. Programs should rely on `code` and the status.

## Endpoints

### Health

| Method and path | Response |
|---|---|
| `GET /health` | `200 {"status":"ok","suggestions":"rules"}` while the database connection is open, otherwise `503 {"status":"unavailable","suggestions":"rules"}`. `suggestions` is `"model"` when a language model is configured and `"rules"` when not (it does not say whether the model is working). |

### Accounts and login

| Method and path | Body | Success |
|---|---|---|
| `POST /auth/register` | `{ "email": "asha@example.com", "displayName": "Asha", "password": "..." }` | `201 { "user": { id, email, displayName, createdAt } }` and the session cookie: registering also logs in |
| `POST /auth/login` | `{ "email": "...", "password": "..." }` | `200 { "user": ... }` and a new session cookie |
| `POST /auth/logout` | none | `200 { "loggedOut": true }`; ends the session and clears the cookie (also fine without a login) |
| `GET /auth/me` | | `200 { "user": ... }`, or `401` when nobody is logged in |

- **Email addresses** are trimmed and lower-cased; two accounts cannot share one (`409`). The address is only checked for the general shape `name@example.com`: nothing is sent to it, so it is **not verified**.
- **Passwords** must have at least 10 characters (and at most 256 bytes); spaces and any characters are allowed. A password is never stored: only the result of scrypt with a random salt is.
- **The session** is a random 256-bit token held in a cookie called `sid` (`HttpOnly`, `SameSite=Lax`, `Path=/`, valid for 30 days, `Secure` when `COOKIE_SECURE=true`). The database stores only a SHA-256 hash of the token. Every login creates a new token; logging out deletes the session on the server, so a copied cookie stops working.
- **A failed login** is always `401` with the message "email or password is incorrect", whether the address exists or not, and takes about the same time either way. After 8 failed attempts in 15 minutes for the same address from the same caller, further attempts get `429` (even with the right password) until the oldest failure is 15 minutes old.
- **Requests from other websites** are refused: a request that changes something (not GET, HEAD or OPTIONS) and carries an `Origin` header naming a different host gets `403`. Requests without an `Origin` header (programs such as curl) are accepted but still need the cookie.
- The user object never contains a password or its hash.

### Groups and members

| Method and path | Body | Success |
|---|---|---|
| `POST /groups` | `{ "name": "Goa trip", "memberNames": ["Bela", "Chirag"] }` | `201`, the group, `Location: /groups/{id}` |
| `GET /groups?limit=20` | | `200 { "groups": [...] }`, **only the groups the caller is a member of**, newest first, `limit` 1 to 100 |
| `GET /groups/{groupId}` | | `200`, the group (`404` if the caller is not a member) |
| `POST /groups/{groupId}/members` | `{ "name": "Chirag" }` or `{ "email": "bela@example.com" }` | `201`, the updated group |
| `POST /groups/{groupId}/leave` | none | `200`, the updated group: the caller has left (needs a balance of zero; not for the leader) |
| `POST /groups/{groupId}/members/{memberId}/remove` | none | `200`, the updated group: the leader removed that member (needs a balance of zero) |
| `POST /groups/{groupId}/members/{memberId}/add-back` | none | `200`, the updated group: the leader brought back a member who had left |
| `POST /groups/{groupId}/hide` | none | `200 { "hidden": true }`: the caller, who has left, took the group off their own list |
| `DELETE /groups/{groupId}` | none | `200 { "deleted": true }`: the leader deleted the group with its expenses and payments, for everybody |

The caller who creates a group becomes its first member and its creator; `memberNames` names the *other* people and may be left out. A person added by `name` is only a name in the group (a friend who does not use the application); a person added by `email` must have registered, and then the group appears in their own list. Send exactly one of `name` and `email`.

A group is `{ id, name, members: [{ id, name, userId, left, leftAt, hidden }], createdBy, createdAt, updatedAt }`. `userId` is the account a member is (`null` for someone who is only a name) and `createdBy` is the account that created the group (its leader). A member who left stays in the list with `left: true` and the time in `leftAt` (`null` otherwise); `hidden` is true once they took the group off their own list.

**Reading and changing.** Everyone who is a member can read a group, even after leaving it. Changing anything (adding people, expenses and payments, editing or voiding them) needs a member who is still in the group; someone who left gets `403`. A group the caller took off their list answers `404` to them, like a group they never belonged to. The rules for leaving, removing, adding back and deleting are in [group-lifecycle.md](group-lifecycle.md). Adding by `name` or `email` someone who left is a `409` pointing to the leader, who brings them back with `add-back`.

### Expenses

| Method and path | Body | Success |
|---|---|---|
| `POST /groups/{groupId}/expenses` | expense content (below) | `201`, the expense, `Location: /expenses/{id}` |
| `GET /groups/{groupId}/expenses?limit=50&includeVoided=false` | | `200 { "expenses": [...] }`, newest first, no history; `limit` 1 to 200 |
| `GET /expenses/{expenseId}` | | `200`, the expense with its `history` |
| `PUT /expenses/{expenseId}` | expense content plus `expectedVersion` | `200`, the updated expense |
| `POST /expenses/{expenseId}/void` | `{ "expectedVersion": 2 }` | `200`, the voided expense |

Expense content: `{ "description": "Dinner", "payerId": "{memberId}", "totalPaise": 9000, "shares": [{ "memberId": "{memberId}", "amountPaise": 3000 }, ...], "category": "Food" }`. `category` is optional and one of `Food`, `Travel`, `Stay`, `Shopping`, `Entertainment`, `Bills`, `Other`; leaving it out means `Other` (also when editing, since an edit replaces the whole content). Earlier versions in `history` carry the category they had. The shares must add up to `totalPaise`, which must be above zero, and every member must belong to the group and must not have left it (a conflict: the person who created the group can add them back first). An expense that names someone who left can no longer be edited or voided.

An expense in a response also has `groupId`, `version`, `voided`, `voidedAt`, `createdAt`, `updatedAt` and (where noted) `history`, the earlier versions oldest first.

**Editing safely.** `PUT` and `void` must say which version the client was looking at. If the stored version has moved on, the answer is `409` and nothing is changed; the client should reload the expense and decide again. Ten edits sent at once from the same version result in exactly one `200` and nine `409`.

### Settlements

| Method and path | Body | Success |
|---|---|---|
| `POST /groups/{groupId}/settlements` | `{ "fromMemberId": "...", "toMemberId": "...", "amountPaise": 2500 }` | `201`, the settlement, `Location: /settlements/{id}` |
| `GET /groups/{groupId}/settlements?limit=50&includeVoided=false` | | `200 { "settlements": [...] }`, newest first |
| `POST /settlements/{settlementId}/void` | none needed | `200`, the voided settlement |

Settlements are never edited; a mistaken one is voided and, if needed, recorded again correctly. A payment cannot name someone who left the group, and one that already does cannot be voided.

### Suggestions

| Method and path | Body | Success |
|---|---|---|
| `POST /groups/{groupId}/suggestions/category` | `{ "description": "Dinner at Zomato" }` | `200 { "category": "Food", "source": "model" }` |
| `POST /groups/{groupId}/suggestions/draft` | `{ "text": "dinner 900 with Bela" }` | `200`, a draft with a `kind`: an expense `{ kind: "expense", description, amountText, payerId, participantIds, category, notes, source }`, or, for a sentence about one person paying another, a payment `{ kind: "payment", amountText, fromMemberId, toMemberId, notes, source }`; nothing is saved |

Both need a member who is still in the group, and share a limit of 20 requests a minute per user (`429`). `source` is `"model"` or `"fallback"`. What is sent to the model, what is checked and what happens when it fails are in [suggestions.md](suggestions.md).

### Balances

| Method and path | Success |
|---|---|
| `GET /groups/{groupId}/balances` | `200 { "balances": [{ "memberId", "balancePaise" }] }` in the group's member order. Positive: the member is owed money. Negative: the member owes money. |
| `GET /groups/{groupId}/suggested-payments` | `200 { "payments": [{ "fromMemberId", "toMemberId", "amountPaise" }] }`, the payments that would settle the group (see [debt-simplification.md](debt-simplification.md); not always the fewest possible). |

Nothing about balances is stored; each request works them out from the group's current, non-voided expenses and settlements.

## Query parameters

`limit` must be a whole number (digits only); whether it is in range is checked by the function behind the route. `includeVoided` must be `true` or `false`. Repeating a parameter, or any other value, is a `400`.

## Known limitations

- **Accounts are basic.** There is no email verification, no password reset or change, and no way to delete an account. The only roles are the group's leader (who removes members and deletes the group) and ordinary members; leadership cannot be handed over, and the leader cannot leave.
- **The login limit lives in the server's memory:** it is forgotten when the server restarts and is not shared between several servers. Registration itself is not rate limited.
- **Adding a person by email tells a logged-in group member whether that address has an account.**
- **Groups created before accounts existed belong to nobody** and cannot be opened by anyone; there is no migration.
- No CORS headers: the web client is served from the same address as the API (`CLIENT_DIST`), and a client on another origin is not supported. The server speaks plain HTTP: a deployment's proxy must provide HTTPS, and `COOKIE_SECURE=true` must be set (see [deployment.md](deployment.md), which also describes the security headers and the request log). Behind a reverse proxy that rewrites the `Host` header, the same-origin check would need that header passed on unchanged.
- Body decoding is done by Express's JSON reader, which accepts any `utf-*` charset name; other charsets get `415`.
- A request with an empty body sent as `application/json` is read as `{}` and then fails the field checks with `400`.
- Lists have a `limit` but no paging offset.
- Writes are not retried by the server; clients that time out cannot tell whether a `POST` happened.
- Tested with Express 5.2.1, Mongoose 9.11.2 and MongoDB 7.0.14 on Node.js 24.11.1 only (the account code uses only Node's built-in `crypto`).
