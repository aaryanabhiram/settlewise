// Opening and closing the one MongoDB connection the application uses.

import mongoose from "mongoose";

// A database that cannot be reached is reported after 10 seconds (the driver waits 30 by default),
// and at most 10 connections are opened: more than this small application can use, and far under
// the 500 that a free hosted database allows.
const CONNECTION_OPTIONS = { serverSelectionTimeoutMS: 10000, maxPoolSize: 10 };

export async function connectToDatabase(uri) {
  if (typeof uri !== "string" || uri === "") {
    throw new Error("database uri must be a non-empty string");
  }
  await mongoose.connect(uri, CONNECTION_OPTIONS);
}

export async function disconnectFromDatabase() {
  await mongoose.disconnect();
}

// True while the connection is open and usable (Mongoose state 1 = "connected").
export function isDatabaseConnected() {
  return mongoose.connection.readyState === 1;
}
