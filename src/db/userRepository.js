// Creating and finding user accounts.
//
// Functions return plain objects: { id, email, displayName, createdAt }. The stored password
// (hash) is never part of that object; the one function that needs it, findUserForLogin,
// returns it separately and only so the caller can compare a password with it.

import { User } from "./userModel.js";
import { AppError, ErrorCode } from "../errors.js";
import { checkId } from "./ids.js";
import { normalizeEmail } from "../emails.js";
import { normalizeName } from "../names.js";

const MONGO_DUPLICATE_KEY = 11000;

function toPlainUser(stored) {
  return {
    id: String(stored._id),
    email: stored.email,
    displayName: stored.displayName,
    createdAt: stored.createdAt,
  };
}

// `passwordHash` is what auth/passwords.js produced; this function does not look at it.
// Registering an address that already has an account is a conflict. The check is made by
// MongoDB's unique index, not by looking first, so two simultaneous registrations cannot
// both win.
export async function createUser({ email, displayName, passwordHash }) {
  const normalizedEmail = normalizeEmail(email);
  const name = normalizeName(displayName, "display name");

  try {
    const created = await User.create({ email: normalizedEmail, displayName: name, passwordHash });
    return toPlainUser(created.toObject());
  } catch (error) {
    if (error.code === MONGO_DUPLICATE_KEY) {
      throw new AppError(ErrorCode.CONFLICT, "an account with this email address already exists");
    }
    throw error;
  }
}

// { user, passwordHash } for the account with this address, or null if there is none.
export async function findUserForLogin(rawEmail) {
  const email = normalizeEmail(rawEmail);
  const stored = await User.findOne({ email }).lean();
  if (stored === null) {
    return null;
  }
  return { user: toPlainUser(stored), passwordHash: stored.passwordHash };
}

// The account with this address, or null.
export async function findUserByEmail(rawEmail) {
  const email = normalizeEmail(rawEmail);
  const stored = await User.findOne({ email }).lean();
  return stored === null ? null : toPlainUser(stored);
}

// The account with this id, or null.
export async function getUserById(userId) {
  checkId(userId, "user id");
  const stored = await User.findById(userId).lean();
  return stored === null ? null : toPlainUser(stored);
}
