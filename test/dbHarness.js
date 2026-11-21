// Test helper (not a test file): starts a real MongoDB server for one test file,
// connects to it, and empties every collection between tests.
// Each test file runs in its own process, so each file gets its own server.

import { MongoMemoryServer } from "mongodb-memory-server";

import { connectToDatabase, disconnectFromDatabase } from "../src/db/connection.js";
import { Group } from "../src/db/groupModel.js";
import { Expense } from "../src/db/expenseModel.js";
import { Settlement } from "../src/db/settlementModel.js";
import { User } from "../src/db/userModel.js";
import { Session } from "../src/db/sessionModel.js";

export async function startTestDatabase() {
  const server = await MongoMemoryServer.create();
  await connectToDatabase(server.getUri());
  // make sure the indexes declared on the models exist before any test runs
  await Promise.all([Group.init(), Expense.init(), Settlement.init(), User.init(), Session.init()]);
  return server;
}

export async function stopTestDatabase(server) {
  await disconnectFromDatabase();
  await server.stop();
}

export async function emptyAllCollections() {
  await Promise.all([
    Group.deleteMany({}),
    Expense.deleteMany({}),
    Settlement.deleteMany({}),
    User.deleteMany({}),
    Session.deleteMany({}),
  ]);
}
