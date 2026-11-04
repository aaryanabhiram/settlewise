// Opening and closing the one MongoDB connection the application uses.

import mongoose from "mongoose";

export async function connectToDatabase(uri) {
  if (typeof uri !== "string" || uri === "") {
    throw new Error("database uri must be a non-empty string");
  }
  await mongoose.connect(uri);
}

export async function disconnectFromDatabase() {
  await mongoose.disconnect();
}

// True while the connection is open and usable (Mongoose state 1 = "connected").
export function isDatabaseConnected() {
  return mongoose.connection.readyState === 1;
}
