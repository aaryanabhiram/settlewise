// Creating, finding and ending login sessions.
//
// A session token is 32 random bytes written as URL-safe text (43 characters): 256 bits that
// nobody can guess. Only its SHA-256 is stored (see sessionModel.js).

import { createHash, randomBytes } from "node:crypto";

import { Session } from "./sessionModel.js";
import { getUserById } from "./userRepository.js";

export const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

const TOKEN_TEXT = /^[A-Za-z0-9_-]{43}$/;

function hashToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

// A new session for this user. Returns the token (to give to the browser, once) and when the
// session ends. Every login gets a new token, so an old token never becomes someone's session.
export async function createSession(userId, { lifetimeMs = SESSION_LIFETIME_MS, now = Date.now } = {}) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now() + lifetimeMs);
  await Session.create({ tokenHash: hashToken(token), userId, expiresAt });
  return { token, expiresAt };
}

// The user whose session this token belongs to, or null (no such session, expired, or the
// text is not a token at all; nothing is looked up for text that cannot be one).
export async function getSessionUser(token, { now = Date.now } = {}) {
  if (typeof token !== "string" || !TOKEN_TEXT.test(token)) {
    return null;
  }
  const session = await Session.findOne({ tokenHash: hashToken(token), expiresAt: { $gt: new Date(now()) } }).lean();
  if (session === null) {
    return null;
  }
  return getUserById(String(session.userId));
}

// Ends the session (logging out). Doing it for a token that is not a session does nothing.
export async function deleteSession(token) {
  if (typeof token !== "string" || !TOKEN_TEXT.test(token)) {
    return;
  }
  await Session.deleteOne({ tokenHash: hashToken(token) });
}
