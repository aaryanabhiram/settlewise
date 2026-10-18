# Net balances

`calculateNetBalances(memberIds, expenses)` in `src/balances.js` turns a list of expenses into one net balance per member. It is a pure function: no database, network or file access, and it never changes what it is given.

## Sign convention

| Balance | Meaning |
|---|---|
| positive | the member is owed money |
| negative | the member owes money |
| zero | the member is settled |

All amounts are integer paise (see [money-and-splits.md](money-and-splits.md)). Balances are *signed* safe integers.

## Inputs

**Members.** `memberIds` is the list of every member of the group: a non-empty array of unique, non-empty strings. The order given is the order of the result. Members are never inferred: a payer or participant who is not in this list is an error.

**Expenses.** An array (possibly empty) of

```js
{ payerId: "alice", totalPaise: 9000, shares: [ { memberId: "alice", amountPaise: 3000 }, ... ] }
```

where `shares` has the shape the split functions return. For each expense:

- `payerId` must be one of the members.
- `totalPaise` must be a non-negative safe integer.
- `shares` must be a non-empty array of `{ memberId, amountPaise }`; amounts must be non-negative safe integers, member ids must be unique within the expense and must be members, and the amounts must add up to exactly `totalPaise`. These checks reuse `splitByExact` from the split module.

## Rules

For each expense, in order:

1. The payer is credited the full `totalPaise`.
2. Each participant is debited their `amountPaise`.

A member's net balance is the sum of everything credited to and debited from them.

**The payer does not have to be a participant.** If Alice pays ₹90 for Bob and Charlie only, Alice is credited ₹90 and debited nothing: Alice +₹90, Bob −₹45, Charlie −₹45. If the payer is also a participant, both rules apply and the payer's own share cancels part of the credit. No special case is needed in either situation.

**Zero-value expenses are accepted** (total 0, every share 0) and change nothing. Rejecting them, if the application wants that, is a decision for a later layer.

**A member who is in no expense** has balance 0.

## Output

A new array with one entry per member, in the order of `memberIds`:

```js
[ { memberId: "alice", balancePaise: 6000 },
  { memberId: "bob", balancePaise: -3000 },
  { memberId: "charlie", balancePaise: -3000 } ]
```

The same input always gives the same output. A settled member's `balancePaise` is `0` (never `-0`).

## Worked example

Alice pays ₹90.00 for an expense split equally between Alice, Bob and Charlie. The equal split gives 3000 paise each.

| Step | Alice | Bob | Charlie |
|---|---|---|---|
| start | 0 | 0 | 0 |
| credit payer 9000 | 9000 | 0 | 0 |
| debit Alice 3000 | 6000 | 0 | 0 |
| debit Bob 3000 | 6000 | −3000 | 0 |
| debit Charlie 3000 | 6000 | −3000 | −3000 |

Alice +₹60, Bob −₹30, Charlie −₹30. The balances add up to 0.

## Errors

Any problem throws an `Error`, and no partial result is returned. Problems inside an expense are reported as `expense <index>: <reason>`, where `<index>` is the zero-based position in the array.

## Why the balances always add up to zero

Take any expense that passes validation, with total *T* and shares *s₁ … sₖ*.

1. Validation guarantees *s₁ + … + sₖ = T* exactly (that is what `splitByExact` checks).
2. The expense changes the balances by +*T* for the payer and −*sᵢ* for each participant. The payer and the participants are separate adjustments, even when the payer is also a participant.
3. So the sum of all balances changes by *T − (s₁ + … + sₖ) = 0*.
4. Before any expense, every balance is 0, so the sum is 0.
5. By induction over the expenses, the sum is 0 after every expense.

This argument assumes the arithmetic is exact. JavaScript numbers are exact for integers up to `Number.MAX_SAFE_INTEGER`. After every single addition the code checks that the new balance is a safe integer, and rejects the whole calculation otherwise. A true sum outside the safe range is always rounded to a value that is not a safe integer, so the check cannot be fooled. Hence every addition that is accepted was exact.

What this does **not** establish: that the split validation is itself correct (it is separately tested), or that the *meaning* of the data is right (for example, that the shares are what the group agreed). The tests check the invariant on fixed and seeded random inputs; they are evidence, not part of the argument.

## Overflow behaviour

The check is applied after each credit or debit, in the order above (credit first, then the shares in list order). It is therefore conservative: it can reject a sequence whose final balance would have fit, if an intermediate step does not. Amounts that large (about ₹90 trillion) are not realistic for this application, so the simplicity is preferred over a cleverer ordering.

## Known limitations

- A single currency (INR) and one flat list of members; there are no groups, dates, or categories at this level.
- The module only adds up expenses. It does not record payments between members; suggesting who should pay whom is the job of [debt-simplification.md](debt-simplification.md).
- Member and expense data must already have the documented shape; nothing is parsed from text here.
- Zero-value expenses are accepted; callers that want to forbid them must check first.
- Errors are free-text messages, not codes.
