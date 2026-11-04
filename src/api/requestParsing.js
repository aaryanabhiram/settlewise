// Reading the parts of an HTTP request that the repositories do not see:
// the JSON body and the query string. Anything wrong is an AppError with code
// invalid_input, which the error handler turns into a 400 response.

import { AppError, ErrorCode } from "../errors.js";

function invalidInput(message) {
  return new AppError(ErrorCode.INVALID_INPUT, message);
}

// The parsed JSON body, which must be an object ({...}), not an array, a
// number, text or nothing. Express leaves req.body undefined when the request
// has no body or is not sent as application/json.
export function bodyOf(req) {
  const body = req.body;
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw invalidInput("request body must be a JSON object (send it with Content-Type: application/json)");
  }
  return body;
}

// ?limit=20 -> 20. Absent -> undefined (the repository then uses its default).
// Whether the number is in range is the repository's decision.
export function limitFrom(query) {
  const raw = query.limit;
  if (raw === undefined) {
    return undefined;
  }
  if (typeof raw !== "string" || !/^[0-9]{1,6}$/.test(raw)) {
    throw invalidInput("limit must be a whole number");
  }
  return Number(raw);
}

// ?includeVoided=true -> true. Absent -> false. Anything but "true" or "false" is refused.
export function includeVoidedFrom(query) {
  const raw = query.includeVoided;
  if (raw === undefined || raw === "false") {
    return false;
  }
  if (raw === "true") {
    return true;
  }
  throw invalidInput("includeVoided must be true or false");
}
