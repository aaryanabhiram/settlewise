// How a user account is stored in MongoDB.
//
// The email address is the account's identity and is unique (MongoDB enforces this with a
// unique index, so two registrations that arrive at the same moment cannot both succeed).
// What is stored for the password is the output of scrypt with its salt (see
// auth/passwords.js), never the password itself.

import mongoose from "mongoose";
import { MAX_EMAIL_LENGTH } from "../emails.js";
import { MAX_NAME_LENGTH } from "../names.js";

const userSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, maxlength: MAX_EMAIL_LENGTH },
    displayName: { type: String, required: true, maxlength: MAX_NAME_LENGTH },
    passwordHash: { type: String, required: true },
  },
  { timestamps: true }
);

export const User = mongoose.model("User", userSchema);
