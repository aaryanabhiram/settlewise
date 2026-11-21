// Refusing requests that another website caused.
//
// A browser sends the login cookie with every request to this server, including requests that
// a page on some other website makes (for example a hidden form that posts to this server's
// address). The cookie's SameSite=Lax setting already stops that for requests that change
// things; this is a second, independent check: browsers add an Origin header to such requests,
// and if it names another site the request is refused.
//
// Requests without an Origin header (programs such as curl, tests, and some older browsers
// for same-site requests) are let through: forging those from another website is not possible
// in a browser, and they still need a valid login cookie to do anything.

import { AppError, ErrorCode } from "../errors.js";

const METHODS_THAT_ONLY_READ = new Set(["GET", "HEAD", "OPTIONS"]);

export function requireSameOrigin(req, res, next) {
  if (METHODS_THAT_ONLY_READ.has(req.method)) {
    next();
    return;
  }

  const origin = req.headers.origin;
  if (origin === undefined) {
    next();
    return;
  }

  let originHost = null;
  try {
    originHost = new URL(origin).host; // "null" (from sandboxed pages) is not a URL: refused below
  } catch {
    originHost = null;
  }
  if (originHost !== req.headers.host) {
    throw new AppError(ErrorCode.FORBIDDEN, "requests from other websites are not accepted");
  }
  next();
}
