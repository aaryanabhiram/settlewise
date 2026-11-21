// Makes sure every index declared on the models exists before the server takes requests.
//
// Mongoose builds indexes in the background after it connects. Most of them only speed
// things up, but one is a rule: the unique index on a user's email address is what stops two
// registrations that arrive at the same moment from both succeeding. If a request could arrive
// before that index is built, the rule would not hold, so the server waits for the indexes
// (Model.init() finishes when they exist) before it starts listening.

import { Group } from "./groupModel.js";
import { Expense } from "./expenseModel.js";
import { Settlement } from "./settlementModel.js";
import { User } from "./userModel.js";
import { Session } from "./sessionModel.js";

export async function ensureIndexes() {
  await Promise.all([Group.init(), Expense.init(), Settlement.init(), User.init(), Session.init()]);
}
