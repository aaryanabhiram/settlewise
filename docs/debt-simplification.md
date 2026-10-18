# Debt simplification

`simplifyDebts(balances)` in `src/simplify.js` turns each member's net balance into a short list of payments that settles everyone. It is a pure function and never changes its input.

## Input and output

**Input:** an array of `{ memberId, balancePaise }`, exactly what `calculateNetBalances` returns (see [net-balances.md](net-balances.md)). Positive means the member is owed money, negative means the member owes money.

It must be a non-empty array of objects with unique, non-empty string ids and safe-integer balances, and the balances must add up to exactly zero. Anything else throws an `Error`. The zero-sum check uses `BigInt`, so it is exact even for very large balances.

**Output:** a new array of payments, in the order they are produced:

```js
[ { fromMemberId: "bob", toMemberId: "alice", amountPaise: 3000 }, ... ]
```

meaning "bob pays alice ₹30.00". Every amount is a positive safe integer. A group where everyone is already settled gives `[]`.

## The method (greedy)

1. Split the members into **creditors** (balance above zero, "is owed") and **debtors** (balance below zero, "owes"). Settled members are left out. Each entry keeps how much remains to be settled, as a positive number.
2. While both lists have someone in them:
   1. Take the creditor who is owed the most and the debtor who owes the most. On a tie, the one who comes first in the input wins.
   2. The debtor pays the creditor the smaller of the two remaining amounts.
   3. Subtract that amount from both. Anyone whose remaining amount is now zero is removed from their list.

### Worked example

Balances: `m0: -6, m1: -5, m2: +3, m3: +3, m4: +5` (paise, to keep the numbers small).

| Step | Largest creditor | Largest debtor | Payment | Left afterwards |
|---|---|---|---|---|
| 1 | m4 (5) | m0 (6) | m0 pays m4 5 | m0 owes 1; creditors m2 3, m3 3 |
| 2 | m2 (3, first of the tie) | m1 (5) | m1 pays m2 3 | m1 owes 2; creditor m3 3 |
| 3 | m3 (3) | m1 (2) | m1 pays m3 2 | m0 owes 1; m3 is owed 1 |
| 4 | m3 (1) | m0 (1) | m0 pays m3 1 | nobody left |

## What is guaranteed

For every valid input:

1. **Everyone ends at zero.** Applying the payments (the payer's balance goes up by the amount, the receiver's goes down) leaves every balance at exactly zero.
2. **At most (k − 1) payments**, where k is the number of members with a non-zero balance, and none at all if k is 0.
3. **Only debtors pay and only creditors receive.** No member both pays and receives, and every payment is for a positive amount.
4. **Deterministic.** The same input always gives the same payments in the same order.

### Why these hold

Let *C* be the sum of the creditors' remaining amounts and *D* the sum of the debtors'. The balances add up to zero, so initially *C = D*.

- Each step lowers both *C* and *D* by the same payment amount, so *C = D* always remains true.
- Each step removes at least one member from a list (the one whose remaining amount equals the payment), so the loop ends.
- When the loop ends, one list is empty. Its sum is zero, so the other sum is zero as well. Every entry in a list is positive, so the other list is empty too. Nobody has anything left to settle, and each member has paid or received exactly their balance: **(1)**.
- Because *C = D*, whenever one list empties the other empties in the same step. So the final step removes two members, and every earlier step removes at least one. With k members in total, that means at most k − 1 steps: **(2)**.
- Debtors and creditors are separate lists with no overlap, and an amount is the smaller of two positive remaining amounts: **(3)**.
- No random choices or unordered data are used. Ties are decided by position: **(4)**.

## Limits

**The result is not always the smallest possible.** Members can sometimes be split into separate groups that each settle among themselves, and that needs fewer payments than the greedy method finds. For `-6, -5, +3, +3, +5` above, greedy needs 4 payments. The members `{+3, +3, -6}` can settle among themselves with 2 payments and `{+5, -5}` with 1, so 3 payments are enough. The smallest possible number of payments equals the number of members with a non-zero balance minus the largest number of zero-sum groups they can be divided into. Finding that division is a subset-sum-style problem for which no efficient exact method is known, and this module deliberately does not attempt it. On a brute-force check of every input with 2 to 6 members and balances from -6 to +6, greedy used more than the minimum for about 5% of the inputs. It never needs more than k − 1.

**Payments may be between people who never dealt with each other.** The method works only from net balances, not from who paid whom.

**The cost is small groups' cost.** Each step scans both lists for the largest entry, and there are at most k − 1 steps, so the work grows with the square of the group size. That is fine for groups of the size this application targets; no measurement has been made.

## Using it with net balances

```js
const balances = calculateNetBalances(members, expenses);
const payments = simplifyDebts(balances);
```

Each payment can be recorded as an expense in which the payer pays the receiver, `{ payerId: fromMemberId, totalPaise: amountPaise, shares: [{ memberId: toMemberId, amountPaise }] }`. Appending those to the original expenses and recalculating gives zero for every member.

## Known limitations

- Not guaranteed to use the fewest possible payments (see above).
- It looks only at net balances; it knows nothing about dates, groups, or who prefers to pay whom.
- Errors are free-text messages, not codes.
- Single currency (INR), integer paise only.
