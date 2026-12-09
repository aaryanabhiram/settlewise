// Headers that tell the browser how much to trust what this server sends. They are set on every
// response, API and web page alike.
//
// The page may load scripts, styles, images and connections from this server only: the client
// uses no outside fonts, scripts or styles and no inline ones, so a script injected into a page
// by some mistake could neither run nor send data anywhere else. `frame-ancestors 'none'` stops
// other sites from showing the application in a frame (clickjacking).
//
// Strict-Transport-Security tells the browser to use HTTPS for this address for a year. It is
// only sent when the application is served over HTTPS (secureHeaders = the Secure cookie
// setting): over plain HTTP the header would be ignored anyway, and a developer's localhost
// should not be pinned to HTTPS.

const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const ONE_YEAR_IN_SECONDS = 31536000;

export function createSecurityHeaders({ https }) {
  return function setSecurityHeaders(req, res, next) {
    res.set("Content-Security-Policy", CONTENT_SECURITY_POLICY);
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Referrer-Policy", "no-referrer");
    res.set("Cross-Origin-Opener-Policy", "same-origin");
    res.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (https) {
      res.set("Strict-Transport-Security", `max-age=${ONE_YEAR_IN_SECONDS}`);
    }
    next();
  };
}
