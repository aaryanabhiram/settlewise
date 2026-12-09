// One line per request: method, path, status and time taken. Nothing else is written: not the
// query string (it could carry anything), not the body, not headers or cookies. Requests to
// /health are left out, because the hosting platform asks for it every few seconds.
//
// The caller's address is written only when asked for (LOG_ADDRESSES=true): it is personal data,
// and it is needed for one purpose, to see which address the server takes for a caller behind a
// proxy, so that TRUST_PROXY can be set correctly (see docs/deployment.md). It is the address
// Express works out (req.ip), which is the one the login limit uses, never a header's raw text.

const MAX_LOGGED_PATH = 200;

// `write` receives each line; tests pass their own.
export function createRequestLog(write = console.log, { includeAddress = false } = {}) {
  return function logRequest(req, res, next) {
    const started = process.hrtime.bigint();
    res.on("finish", () => {
      const path = req.originalUrl.split("?")[0].slice(0, MAX_LOGGED_PATH);
      if (path === "/health" && res.statusCode === 200) {
        return;
      }
      const milliseconds = Number((process.hrtime.bigint() - started) / 1000000n);
      const address = includeAddress ? ` from ${req.ip ?? "unknown"}` : "";
      write(`${req.method} ${path} ${res.statusCode} ${milliseconds}ms${address}`);
    });
    next();
  };
}
