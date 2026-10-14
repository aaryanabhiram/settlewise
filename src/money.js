// Money is stored as a whole number of paise (1 rupee = 100 paise).
// A "paise value" is a non-negative safe integer: 0 .. Number.MAX_SAFE_INTEGER.
// No floating-point arithmetic is used to read or print money.

const PAISE_PER_RUPEE = 100;

// Accepted rupee text: digits, optionally followed by "." and one or two digits.
//   no sign, no spaces, no thousands separators, no leading zeros ("007"),
//   no bare "." ("5." and ".5" are rejected).
const RUPEE_TEXT_PATTERN = /^(0|[1-9][0-9]*)(\.[0-9]{1,2})?$/;

export function assertPaise(value, label = "amount") {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${label} must be a safe integer number of paise, got ${String(value)}`);
  }
  if (value < 0) {
    throw new Error(`${label} must not be negative, got ${value}`);
  }
}

export function parseRupeesToPaise(text) {
  if (typeof text !== "string") {
    throw new Error("rupee amount must be a string");
  }

  const match = RUPEE_TEXT_PATTERN.exec(text);
  if (match === null) {
    throw new Error(`invalid rupee amount: "${text}"`);
  }

  const rupeeDigits = match[1];
  // match[2] is undefined when there is no decimal part, otherwise ".5" or ".50".
  // Pad on the right so "5" means 50 paise and "05" means 5 paise.
  const paiseDigits = match[2] === undefined ? "00" : match[2].slice(1).padEnd(2, "0");

  // BigInt keeps the arithmetic exact even when the text is far larger than
  // Number can hold; the size check happens before converting back.
  const totalPaise = BigInt(rupeeDigits) * BigInt(PAISE_PER_RUPEE) + BigInt(paiseDigits);
  if (totalPaise > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error(`rupee amount is too large: "${text}"`);
  }

  return Number(totalPaise);
}

export function formatPaise(paise) {
  assertPaise(paise, "amount");

  const rupees = Math.floor(paise / PAISE_PER_RUPEE);
  const remainderPaise = paise % PAISE_PER_RUPEE;
  const paiseText = String(remainderPaise).padStart(2, "0");

  return `₹${rupees}.${paiseText}`;
}
