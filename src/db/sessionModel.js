// How a login session is stored in MongoDB.
//
// The browser holds a random token (in a cookie); the database holds only the SHA-256 of that
// token. If the database were copied, the copies of the sessions could not be used to log in,
// because the token cannot be worked out from its hash.
//
// MongoDB deletes a session by itself after `expiresAt` (the "TTL" index below). That clean-up
// runs about once a minute, so lookups also check the expiry time themselves.

import mongoose from "mongoose";

const sessionSchema = new mongoose.Schema(
  {
    tokenHash: { type: String, required: true, unique: true },
    userId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Session = mongoose.model("Session", sessionSchema);
