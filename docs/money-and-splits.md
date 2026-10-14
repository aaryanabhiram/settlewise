# Money and splits

## Representation

An amount of money is a **number of paise**: a JavaScript number that is a *safe integer* and is *not negative* (`0` to `9007199254740991`). One rupee is 100 paise. Rupee text is converted once, at the edge of the system; everything inside works in paise.

Floating point cannot store most decimal fractions exactly (`0.1 + 0.2 === 0.30000000000000004`, and `19.99 * 100 === 1998.9999999999998`). Whole numbers of paise never have this problem, as long as they stay below `Number.MAX_SAFE_INTEGER`, which is about ₹90 trillion.

Currency is assumed to be INR. There is no currency field.

## Accepted rupee text

`parseRupeesToPaise(text)` accepts a string that matches:

```
whole rupees, optionally followed by "." and one or two digits
```

as the pattern `^(0|[1-9][0-9]*)(\.[0-9]{1,2})?$`.

| Input | Result |
|---|---|
| `"12"` | 1200 |
| `"12.5"` | 1250 |
| `"12.50"` | 1250 |
| `"12.05"` | 1205 |
| `"0"`, `"0.00"` | 0 |
| `"90071992547409.91"` | 9007199254740991 (the largest accepted value) |

Rejected: the empty string, signs (`-5`, `+5`), a missing digit before or after the point (`.5`, `5.`), more than two decimals (`1.234`), leading zeros (`007`), thousands separators (`1,000`), exponents (`1e3`), spaces or newlines anywhere, non-ASCII digits, and anything that is not a string (including numbers, so `12.5` is not accepted). A value above `9007199254740991` paise is rejected as too large.

The conversion never uses floating point. The text is split into a rupee part and a paise part (padded on the right, so `"5"` after the point means 50 paise), and combined with `BigInt` so the size check is exact even for absurdly long inputs.

**Zero is allowed at this layer.** `"0"` and `"0.00"` parse to 0, and `assertPaise(0)` passes. Whether an expense of zero is meaningful is a rule for the expense layer, not for money arithmetic.

## Validation of a single amount

`assertPaise(value, label)` throws unless `value` is a safe integer and not negative. It is the guard used everywhere an amount enters the code. `formatPaise(paise)` validates and then prints, for example `1250` as `₹12.50`.

## Equal split

`splitEqually(totalPaise, memberIds)` returns one share per member, in the order the members were given.

With `count` members, let

```
baseShare  = floor(total / count)
extraPaise = total mod count          (0 <= extraPaise < count)
```

The first `extraPaise` members receive `baseShare + 1`; everyone else receives `baseShare`.

Example: 10000 paise between three members gives 3334, 3333, 3333.

**Why it adds up.** `extraPaise` members get `baseShare + 1` and `count - extraPaise` members get `baseShare`, so the shares add up to `count * baseShare + extraPaise`, which is `total` by the definition of floor division and remainder. No two shares differ by more than one paise.

**The remainder rule depends on member order.** The first members in the list pay the extra paise. The function is deterministic for a given list, but it does not try to rotate the extra paise fairly over many expenses. Choosing a stable member order (for example, order of joining the group) is the caller's responsibility.

Rejected: an empty or non-array member list, duplicate member ids, member ids that are not non-empty strings, and a total that fails `assertPaise`. A total of 0 is allowed and gives every member 0. A total smaller than the number of members is allowed and gives some members 0.

## Exact split

`splitByExact(totalPaise, shares)` takes shares such as `{ memberId: "asha", amountPaise: 700 }` and checks them; it does not adjust or round anything.

It rejects: an empty or non-array list, entries that are not objects, member ids that are invalid or duplicated, any amount that fails `assertPaise`, and a list whose amounts do not add up to exactly the total. Amounts of 0 are allowed. The result is a new array of new objects containing only `memberId` and `amountPaise`.

The sum is accumulated one amount at a time and compared with the total after each addition, so processing stops at the first amount that takes it past the total. That single addition can land beyond the safe-integer range, where JavaScript may round it, but the rounded value is still greater than the total, so it is rejected. A running sum that has not passed the total is never rounded.

## Two different kinds of correctness

1. **Validation** checks one input at run time. `splitByExact` refuses a list that does not add up, because that is the property of *this particular input*.
2. **The invariant** is a claim about *every* valid call: for any valid `total` and member list, `splitEqually` returns shares that are non-negative integers and add up to `total`. This is not checked per call. It follows from the reasoning above, and the tests probe it with fixed and generated cases.

Tests (including the generated ones) are evidence, not a proof. The generated cases use a fixed seed, so a run is repeatable, but they only sample the space of inputs.

## Errors

All failures throw a plain `Error` with a message that names the problem. Nothing is silently corrected, and no function modifies its arguments.

## Known limitations

- INR only; no currency handling or localisation (no digit grouping in `formatPaise`).
- No rounding modes or percentage/share-based splits. Only equal and exact splits exist.
- `splitEqually` favours the earliest members in the list with extra paise.
- Member ids are only checked as non-empty strings; whether they refer to real members is a concern for later layers.
- Error messages are free text, not machine-readable codes.
- Behaviour is tested on Node.js 24.11.1 only.
