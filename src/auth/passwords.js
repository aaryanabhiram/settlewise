// Passwords: the rules for choosing one, and storing and checking it safely.
//
// A password is never stored. What is stored is the result of scrypt, a function that is
// deliberately slow and memory-hungry (so guessing millions of passwords against a stolen
// database is expensive), mixed with a random salt (so two equal passwords give different
// results and precomputed tables are useless). scrypt comes with Node.js (the `crypto`
// module); no package is needed.
//
// A stored password looks like:   scrypt$16$<salt>$<hash>
// where 16 is the cost (the work is 2^16 steps), and salt and hash are base64 text. The cost
// is stored with the result, so it can be raised later while old passwords still verify.

import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

import { AppError, ErrorCode } from "../errors.js";

const scryptAsync = promisify(scrypt);

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_BYTES = 256; // longer input is refused before any slow work is done
export const DEFAULT_COST = 16; // N = 2^16: about 64 MiB of memory per hash
export const MAX_COST = 20; // a stored cost above this is treated as damaged, not obeyed

const SALT_BYTES = 16;
const KEY_BYTES = 64;
const BLOCK_SIZE = 8;
const PARALLELISM = 1;

// Throws an AppError (invalid_input) if the password is not acceptable.
export function checkPasswordRules(password) {
  if (typeof password !== "string") {
    throw new AppError(ErrorCode.INVALID_INPUT, "password must be a string");
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new AppError(ErrorCode.INVALID_INPUT, `password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  if (Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
    throw new AppError(ErrorCode.INVALID_INPUT, `password must be at most ${MAX_PASSWORD_BYTES} bytes`);
  }
  if (password.trim() === "") {
    throw new AppError(ErrorCode.INVALID_INPUT, "password must not be only spaces");
  }
}

// scrypt needs about 128 * N * r bytes of memory; Node refuses by default if that is not below
// its limit, so the limit is raised to twice what is needed.
function deriveKey(password, salt, cost) {
  const n = 2 ** cost;
  return scryptAsync(password, salt, KEY_BYTES, {
    N: n,
    r: BLOCK_SIZE,
    p: PARALLELISM,
    maxmem: 128 * n * BLOCK_SIZE * 2,
  });
}

// The password must already have passed checkPasswordRules.
export async function hashPassword(password, cost = DEFAULT_COST) {
  const salt = randomBytes(SALT_BYTES);
  const key = await deriveKey(password, salt, cost);
  return `scrypt$${cost}$${salt.toString("base64")}$${key.toString("base64")}`;
}

// Splits a stored password into its parts, or returns null if it does not have the expected form.
function parseStored(stored) {
  if (typeof stored !== "string") {
    return null;
  }
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "scrypt" || !/^[0-9]{1,2}$/.test(parts[1])) {
    return null;
  }
  const cost = Number(parts[1]);
  const salt = Buffer.from(parts[2], "base64");
  const key = Buffer.from(parts[3], "base64");
  if (cost < 1 || cost > MAX_COST || salt.length !== SALT_BYTES || key.length !== KEY_BYTES) {
    return null;
  }
  return { cost, salt, key };
}

// True only if `password` is the one that produced `stored`. A damaged stored value is simply
// "no match". The comparison takes the same time wherever the two values first differ.
export async function verifyPassword(password, stored) {
  const parsed = parseStored(stored);
  if (typeof password !== "string" || parsed === null) {
    return false;
  }
  const key = await deriveKey(password, parsed.salt, parsed.cost);
  return timingSafeEqual(key, parsed.key);
}
