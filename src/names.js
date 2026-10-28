// Rules for the names of groups and members and for expense descriptions.
// Pure functions, no database.

import { AppError, ErrorCode } from "./errors.js";

export const MAX_NAME_LENGTH = 60;
export const MAX_DESCRIPTION_LENGTH = 100;

// Anything in the ASCII control range (tab, newline, escape, ...) and DEL.
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

// Returns the text with leading and trailing spaces removed, or throws.
// Length is counted in JavaScript string units (UTF-16), not in visible characters.
function normalizeText(rawText, label, maxLength) {
  if (typeof rawText !== "string") {
    throw new AppError(ErrorCode.INVALID_INPUT, `${label} must be a string`);
  }

  const text = rawText.trim();
  if (text === "") {
    throw new AppError(ErrorCode.INVALID_INPUT, `${label} must not be empty`);
  }
  if (text.length > maxLength) {
    throw new AppError(ErrorCode.INVALID_INPUT, `${label} must be at most ${maxLength} characters`);
  }
  if (CONTROL_CHARACTERS.test(text)) {
    throw new AppError(ErrorCode.INVALID_INPUT, `${label} must not contain control characters`);
  }
  return text;
}

export function normalizeName(rawName, label) {
  return normalizeText(rawName, label, MAX_NAME_LENGTH);
}

export function normalizeDescription(rawDescription, label) {
  return normalizeText(rawDescription, label, MAX_DESCRIPTION_LENGTH);
}

// The form of a name used to decide whether two names are "the same":
// "Asha" and "asha" are the same member name inside one group.
// toLowerCase is plain Unicode lower-casing, not a full locale-aware comparison.
export function nameKeyOf(name) {
  return name.toLowerCase();
}
