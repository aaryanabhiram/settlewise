// Turning failures into HTTP responses.
//
// Every error response has the same shape:
//   { "error": { "code": "...", "message": "..." } }
//
// AppError codes map to statuses:  invalid_input -> 400, unauthenticated -> 401,
// forbidden -> 403, not_found -> 404, conflict -> 409, rate_limited -> 429.
// Problems with reading the request itself (bad JSON, body too large, ...) get
// their own responses. Anything else is a bug or an outage: it is logged here,
// and the client only sees a generic 500, never the details.

import { AppError, ErrorCode } from "../errors.js";

export const ApiErrorCode = {
  PAYLOAD_TOO_LARGE: "payload_too_large",
  UNSUPPORTED_MEDIA_TYPE: "unsupported_media_type",
  INTERNAL_ERROR: "internal_error",
};

const STATUS_FOR_APP_ERROR_CODE = {
  [ErrorCode.INVALID_INPUT]: 400,
  [ErrorCode.UNAUTHENTICATED]: 401,
  [ErrorCode.FORBIDDEN]: 403,
  [ErrorCode.NOT_FOUND]: 404,
  [ErrorCode.CONFLICT]: 409,
  [ErrorCode.RATE_LIMITED]: 429,
};

function sendError(res, status, code, message) {
  res.status(status).json({ error: { code, message } });
}

// For requests whose path matches no route.
export function handleUnknownRoute(req, res) {
  sendError(res, 404, ErrorCode.NOT_FOUND, `there is no route for ${req.method} ${req.path}`);
}

// Errors raised while Express reads the request (the body parser's errors carry
// an HTTP status in the 400s). Returns null for anything else.
function readingProblemFrom(error) {
  const status = error.status;
  if (!Number.isInteger(status) || status < 400 || status > 499) {
    return null;
  }
  if (error.type === "entity.parse.failed") {
    return { status: 400, code: ErrorCode.INVALID_INPUT, message: "request body is not valid JSON" };
  }
  if (status === 413) {
    return { status, code: ApiErrorCode.PAYLOAD_TOO_LARGE, message: "request body is too large" };
  }
  if (status === 415) {
    return { status, code: ApiErrorCode.UNSUPPORTED_MEDIA_TYPE, message: "the request body type is not supported" };
  }
  return { status: 400, code: ErrorCode.INVALID_INPUT, message: "the request could not be read" };
}

// Express recognises an error handler by its four parameters, so `next` must
// stay in the list even though it is only used in one case.
export function handleError(error, req, res, next) {
  if (res.headersSent) {
    next(error); // the response has begun; let Express close the connection
    return;
  }

  if (error instanceof AppError && STATUS_FOR_APP_ERROR_CODE[error.code] !== undefined) {
    sendError(res, STATUS_FOR_APP_ERROR_CODE[error.code], error.code, error.message);
    return;
  }

  const readingProblem = readingProblemFrom(error);
  if (readingProblem !== null) {
    sendError(res, readingProblem.status, readingProblem.code, readingProblem.message);
    return;
  }

  console.error(error);
  sendError(res, 500, ApiErrorCode.INTERNAL_ERROR, "internal server error");
}
