// Ids that reach the storage layer as text must be exactly 24 hexadecimal
// characters (either case). Numbers, ObjectId objects and Buffers are refused:
// the application boundary deals in text ids, whatever a library would accept.

import { AppError, ErrorCode } from "../errors.js";

const OBJECT_ID_TEXT = /^[0-9a-f]{24}$/i;

export function checkId(id, label) {
  if (typeof id !== "string" || !OBJECT_ID_TEXT.test(id)) {
    throw new AppError(ErrorCode.INVALID_INPUT, `${label} must be a 24-character hex string`);
  }
}
