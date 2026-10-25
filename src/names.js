// Rules for the names of groups and members. Pure functions, no database.

import { AppError, ErrorCode } from "./errors.js";

export const MAX_NAME_LENGTH = 60;

// Anything in the ASCII control range (tab, newline, escape, ...) and DEL.
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

// Returns the name with leading and trailing spaces removed, or throws.
// Length is counted in JavaScript string units (UTF-16), not in visible characters.
export function normalizeName(rawName, label) {
  if (typeof rawName !== "string") {
    throw new AppError(ErrorCode.INVALID_INPUT, `${label} must be a string`);
  }

  const name = rawName.trim();
  if (name === "") {
    throw new AppError(ErrorCode.INVALID_INPUT, `${label} must not be empty`);
  }
  if (name.length > MAX_NAME_LENGTH) {
    throw new AppError(ErrorCode.INVALID_INPUT, `${label} must be at most ${MAX_NAME_LENGTH} characters`);
  }
  if (CONTROL_CHARACTERS.test(name)) {
    throw new AppError(ErrorCode.INVALID_INPUT, `${label} must not contain control characters`);
  }
  return name;
}

// The form of a name used to decide whether two names are "the same":
// "Asha" and "asha" are the same member name inside one group.
// toLowerCase is plain Unicode lower-casing, not a full locale-aware comparison.
export function nameKeyOf(name) {
  return name.toLowerCase();
}
