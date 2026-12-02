# Expenses, settlements and stored balances

This layer stores a group's **expenses** and **settlements** and works out balances and suggested payments from them. It builds on the groups and members described in [persistence.md](persistence.md) and on the pure money, split, balance and simplification code. It is in `src/db/` (`expenseRepository.js`, `settlementRepository.js`, `groupBalances.js`).

All functions take plain values and return plain objects, throw `AppError` with the codes `invalid_input`, `not_found` or `conflict`, and refer to members by the string ids of the group's members.

## Expenses

### What is stored

One document per expense, in the `expenses` collection:

```js
{
  groupId, description, payerId, totalPaise,
  shares: [ { memberId, amountPaise }, ... ],
  category,       // one of Food, Travel, Stay, Shopping, Entertainment, Bills, Other
  version,        // 1 when created, +1 for every edit or void
  voidedAt,       // null, or the time the expense was voided
  history: [ { version, description, payerId, totalPaise, shares, category, replacedAt }, ... ],
  createdAt, updatedAt
}
```

The document holds the **current** content. Each time the expense is edited or voided, the content it had until then is added to `history` (oldest first) in the same atomic update. Expenses are never deleted and never overwritten without a trace. An index on `(groupId, createdAt desc)` supports listing a group's expenses.

### Functions (`src/db/expenseRepository.js`)

| Function | What it does |
|---|---|
| `createExpense(groupId, input)` | Validates and stores a new expense at version 1. |
| `getExpense(expenseId)` | Returns one expense with its `history`. |
| `listExpenses(groupId, { limit = 50, includeVoided = false })` | Newest first, without `history`. `limit` 1 to 200. |
| `updateExpense(expenseId, expectedVersion, input)` | Replaces the content. Returns the new version with its `history`. |
| `voidExpense(expenseId, expectedVersion)` | Marks the expense voided. It stays readable. |

`input` is `{ description, payerId, totalPaise, shares }`. Unknown fields are ignored. An update replaces the whole content; nothing is merged with the old content.

### Rules for the content

- `description`: a string, 1 to 100 characters after trimming, no control characters.
- `payerId` and every `shares[].memberId` must be members **of this group**.
- `totalPaise` is a whole number of paise, **greater than zero**. (The lower-level money code allows zero; a stored expense of nothing has no meaning, so it is refused here.)
- `shares` follow the exact-split rules: amounts are whole non-negative paise (a share of 0 is allowed), member ids are not repeated, and the amounts add up exactly to `totalPaise`.
- The payer does not have to take part in the expense.
- `category` is optional and must be one of the seven listed above (capitals and surrounding spaces are ignored); leaving it out means `Other`. Because an edit replaces the whole content, an edit that leaves it out resets it to `Other`. Expenses stored before categories existed read as `Other`, in their history too. How a category is suggested is in [suggestions.md](suggestions.md).

### Changing an expense safely (optimistic concurrency)

Two people can look at the same expense and both press "save". If the second save simply overwrote the first, the first person's change would be lost without anyone knowing. To prevent that, every change names the version it was based on:

1. The caller reads the expense (it has `version: 3`, say).
2. The caller calls `updateExpense(id, 3, newContent)`.
3. The change is applied **only if** the stored version is still 3. The write is a single atomic MongoDB update whose filter includes `version: 3`, so it is decided at the moment of writing, not earlier.
4. If someone else got there first (the version is now 4), the call fails with a `conflict`: *"the expense is at version 4, but version 3 was expected; reload it and try again"*. Nothing is written.

When ten changes are started together from the same version, exactly one is applied and the other nine receive a conflict. The old content that the winner replaced is recorded in `history` exactly once.

Also a `conflict`: changing an expense that has been voided, and editing one that has already been edited 100 times (voiding is still allowed at that point). Messages are explanatory text, the code is what programs should rely on.

### Voiding

`voidExpense` is the way to remove an expense from the books. It sets `voidedAt`, raises the version and records the previous content like any other change. A voided expense is no longer counted in balances, is left out of `listExpenses` unless `includeVoided` is true, and can neither be edited nor voided again. There is no way to un-void; record a new expense instead.

## Settlements

A settlement is a payment from one member to another: `{ fromMemberId, toMemberId, amountPaise }`.

| Function | What it does |
|---|---|
| `recordSettlement(groupId, input)` | Stores a payment. |
| `listSettlements(groupId, { limit = 50, includeVoided = false })` | Newest first. |
| `voidSettlement(settlementId)` | Marks a settlement voided. |

Rules: both members must be in the group, they must be different members, and the amount is whole paise greater than zero.

**Settlements are never edited.** A settlement recorded by mistake is voided and, if needed, a correct one is recorded. That keeps them simple: the only change a settlement can go through is voiding, which is decided atomically by the filter "not voided yet", so two simultaneous voids give one success and one `conflict`.

## Balances and suggested payments (`src/db/groupBalances.js`)

Nothing about balances is stored. Each call reads the group, its expenses and its settlements that are not voided, and runs the pure code:

- `getGroupBalances(groupId)` returns `[{ memberId, balancePaise }]` in the group's member order (positive: is owed money; negative: owes money). A settlement counts as an expense in which the paying member pays the receiving member.
- `getSuggestedPayments(groupId)` returns the payments `simplifyDebts` proposes for those balances (see [debt-simplification.md](debt-simplification.md)).

Recording every suggested payment as a settlement brings every balance to zero.

The expenses and the settlements are read with two separate queries. If someone changes the data in between, one read can include the change and the other not. The balances are still a valid set (they add up to zero) because every stored expense and settlement balances on its own; they may just not describe a single instant.

## Why members can be trusted to exist

An expense is checked against the group's members when it is stored. Members can currently only be added to a group, never removed, so a member that was valid when the expense was stored stays valid. If member removal is ever introduced, this assumption has to be revisited.

## Known limitations

- Balances are computed from **all** non-voided expenses and settlements of the group, read into memory. There is no cap on how many a group may have, and the cost grows with the number.
- `history` is embedded in the expense and capped at 100 edits per expense.
- An edit replaces the whole content; there is no partial update, and no record of *who* made a change (there are no users yet).
- Voiding cannot be undone.
- Members cannot be removed, and groups, expenses and settlements cannot be deleted.
- No authentication: anyone able to call these functions can change any group.
- The two reads behind balances are not a single snapshot (see above).
- Timestamps come from the application server's clock.
- Currency is a single unnamed currency in integer paise.
- Tested against MongoDB 7.0.14 and Mongoose 9.11.2 on Node.js 24.11.1 only.
