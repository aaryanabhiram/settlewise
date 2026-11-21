// Registering, logging in and out, and finding out who is logged in; plus the two pieces of
// middleware that identify the caller for every other route.
//
//   POST /auth/register  { email, displayName, password }  -> 201 { user }, logged in
//   POST /auth/login     { email, password }               -> 200 { user }
//   POST /auth/logout                                      -> 200 { loggedOut: true }
//   GET  /auth/me                                          -> 200 { user }, or 401
//
// Being logged in means holding a session cookie (see auth/cookies.js and db/sessionRepository.js).

import express from "express";

import { AppError, ErrorCode } from "../errors.js";
import { SESSION_COOKIE_NAME, clearedSessionCookie, parseCookies, sessionCookie } from "../auth/cookies.js";
import { SESSION_LIFETIME_MS, createSession, deleteSession, getSessionUser } from "../db/sessionRepository.js";
import { bodyOf } from "./requestParsing.js";

function tokenFrom(req) {
  return parseCookies(req.headers.cookie)[SESSION_COOKIE_NAME];
}

// Sets req.user to the logged-in user, or to null. Runs for every request.
export async function attachUser(req, res, next) {
  const token = tokenFrom(req);
  req.user = token === undefined ? null : await getSessionUser(token);
  next();
}

// Stops requests from people who are not logged in.
export function requireLogin(req, res, next) {
  if (req.user === null) {
    throw new AppError(ErrorCode.UNAUTHENTICATED, "log in to use this");
  }
  next();
}

// What failed logins are counted by: the email address (as typed, lower-cased) together with the
// caller's network address. Counting by address alone would let one person lock out everybody
// behind the same router; counting by email alone would let a stranger lock out one account.
function limiterKey(email, ip) {
  const emailPart = typeof email === "string" ? email.trim().toLowerCase().slice(0, 254) : "";
  return `${emailPart}|${ip}`;
}

export function createAuthRouter({ accounts, limiter, secureCookies }) {
  const router = express.Router();
  const maxAgeSeconds = Math.floor(SESSION_LIFETIME_MS / 1000);

  async function startSession(res, user) {
    const session = await createSession(user.id);
    res.append("Set-Cookie", sessionCookie(session.token, { maxAgeSeconds, secure: secureCookies }));
  }

  router.post("/auth/register", async (req, res) => {
    const body = bodyOf(req);
    const user = await accounts.register({ email: body.email, displayName: body.displayName, password: body.password });
    await startSession(res, user);
    res.status(201).json({ user });
  });

  router.post("/auth/login", async (req, res) => {
    const body = bodyOf(req);
    const key = limiterKey(body.email, req.ip);

    const waitMs = limiter.waitMs(key);
    if (waitMs > 0) {
      res.set("Retry-After", String(Math.ceil(waitMs / 1000)));
      throw new AppError(ErrorCode.RATE_LIMITED, "too many failed attempts; wait a while and try again");
    }

    const user = await accounts.logIn(body.email, body.password);
    if (user === null) {
      limiter.recordFailure(key);
      throw new AppError(ErrorCode.UNAUTHENTICATED, "email or password is incorrect");
    }

    limiter.recordSuccess(key);
    await startSession(res, user);
    res.json({ user });
  });

  // Works with or without a session: whatever the browser holds is ended and forgotten.
  router.post("/auth/logout", async (req, res) => {
    await deleteSession(tokenFrom(req));
    res.append("Set-Cookie", clearedSessionCookie({ secure: secureCookies }));
    res.json({ loggedOut: true });
  });

  router.get("/auth/me", (req, res) => {
    if (req.user === null) {
      throw new AppError(ErrorCode.UNAUTHENTICATED, "not logged in");
    }
    res.json({ user: req.user });
  });

  return router;
}
