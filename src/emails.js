// The rule for email addresses. Pure function, no database.
//
// An address is only checked for its general shape (something@something.something, no spaces):
// the full rules of email addresses are far more complicated, and the only real test of an
// address is to send a message to it, which this application does not do.

import { AppError, ErrorCode } from "./errors.js";

export const MAX_EMAIL_LENGTH = 254; // the longest address that email systems accept

const LOOKS_LIKE_AN_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

// Returns the address trimmed and in lower case (so "Asha@Example.com" and "asha@example.com"
// are one account), or throws an AppError with code invalid_input.
export function normalizeEmail(rawEmail) {
  if (typeof rawEmail !== "string") {
    throw new AppError(ErrorCode.INVALID_INPUT, "email must be a string");
  }

  const email = rawEmail.trim().toLowerCase();
  if (email === "") {
    throw new AppError(ErrorCode.INVALID_INPUT, "email must not be empty");
  }
  if (email.length > MAX_EMAIL_LENGTH) {
    throw new AppError(ErrorCode.INVALID_INPUT, `email must be at most ${MAX_EMAIL_LENGTH} characters`);
  }
  if (CONTROL_CHARACTERS.test(email) || !LOOKS_LIKE_AN_EMAIL.test(email)) {
    throw new AppError(ErrorCode.INVALID_INPUT, "email must look like name@example.com");
  }
  return email;
}
