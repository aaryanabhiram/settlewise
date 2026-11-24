// Deleting a group for good, with everything recorded in it.
//
// The group document is deleted first, in one atomic step that also checks who is asking. After
// that nobody can reach the group, so the expenses and payments that belonged to it can no longer
// be seen; they are removed next. If the server stopped between the two steps, those records
// would stay in the database unreachable, which wastes space but shows nothing to anybody.
// (MongoDB could make both steps one transaction, but that needs a replica set, which a plain
// single server does not have.)

import { Group } from "./groupModel.js";
import { Expense } from "./expenseModel.js";
import { Settlement } from "./settlementModel.js";
import { checkId } from "./ids.js";
import { AppError, ErrorCode } from "../errors.js";

// Deletes the group if `userId` is the account that created it. Resolves to nothing.
export async function deleteGroupAndRecords(groupId, userId) {
  checkId(groupId, "group id");
  checkId(userId, "user id");

  const deleted = await Group.findOneAndDelete({ _id: groupId, createdBy: userId }).lean();
  if (deleted === null) {
    const existing = await Group.findById(groupId).lean();
    if (existing === null) {
      throw new AppError(ErrorCode.NOT_FOUND, `no group with id ${groupId}`);
    }
    throw new AppError(ErrorCode.FORBIDDEN, "only the person who created the group can delete it");
  }

  await Expense.deleteMany({ groupId });
  await Settlement.deleteMany({ groupId });
}
