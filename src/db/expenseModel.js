// How an expense is stored in MongoDB.
//
// One document per expense. It holds the CURRENT content plus a `version`
// number and a `history` array: every time the expense is changed or voided,
// the content it had before goes into `history` in the same atomic update.
// Nothing is ever overwritten without a trace, and the expense is never
// deleted: a voided expense keeps `voidedAt` and stays readable.
//
// Members are referred to by their id (the string form of the member's _id in
// the group document).

import mongoose from "mongoose";
import { MAX_DESCRIPTION_LENGTH } from "../names.js";
import { CATEGORIES, DEFAULT_CATEGORY } from "../categories.js";

const shareSchema = new mongoose.Schema(
  {
    memberId: { type: String, required: true },
    amountPaise: { type: Number, required: true },
  },
  { _id: false }
);

// What the expense looked like before a change.
const previousVersionSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    description: { type: String, required: true },
    payerId: { type: String, required: true },
    totalPaise: { type: Number, required: true },
    shares: { type: [shareSchema], default: [] },
    // expenses stored before categories existed have none; they read as the default
    category: { type: String, enum: CATEGORIES, default: DEFAULT_CATEGORY },
    replacedAt: { type: Date, required: true },
  },
  { _id: false }
);

const expenseSchema = new mongoose.Schema(
  {
    groupId: { type: mongoose.Schema.Types.ObjectId, required: true },
    description: { type: String, required: true, maxlength: MAX_DESCRIPTION_LENGTH },
    payerId: { type: String, required: true },
    totalPaise: { type: Number, required: true },
    shares: { type: [shareSchema], default: [] },
    category: { type: String, enum: CATEGORIES, default: DEFAULT_CATEGORY },
    version: { type: Number, required: true, default: 1 },
    voidedAt: { type: Date, default: null },
    history: { type: [previousVersionSchema], default: [] },
  },
  { timestamps: true } // adds createdAt and updatedAt
);

// Listing a group's expenses, newest first.
expenseSchema.index({ groupId: 1, createdAt: -1 });

export const Expense = mongoose.model("Expense", expenseSchema);
