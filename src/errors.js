// Errors that the persistence layer throws on purpose, so that callers (later,
// the HTTP layer) can tell the kinds of failure apart without reading messages.
//
//   invalid_input  the caller supplied something unacceptable (bad name, bad id)
//   not_found      the input was fine but the thing it names does not exist
//   conflict       the input was fine but clashes with what is already stored
//   unauthenticated  the caller is not logged in (or the login details were wrong)
//   forbidden      the request was understood but must not be carried out
//   rate_limited   too many attempts; try again later

export const ErrorCode = {
  INVALID_INPUT: "invalid_input",
  NOT_FOUND: "not_found",
  CONFLICT: "conflict",
  UNAUTHENTICATED: "unauthenticated",
  FORBIDDEN: "forbidden",
  RATE_LIMITED: "rate_limited",
};

export class AppError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "AppError";
    this.code = code;
  }
}
