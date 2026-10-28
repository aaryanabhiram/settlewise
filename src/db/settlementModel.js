// How a settlement (a payment from one member to another) is stored.
//
// A settlement is never edited. If one was recorded by mistake it is voided
// (`voidedAt` is set) and, if needed, the correct one is recorded as a new
// settlement. Voiding is the only change a settlement ever goes through.

import mongoose from "mongoose";

const settlementSchema = new mongoose.Schema(
  {
    groupId: { type: mongoose.Schema.Types.ObjectId, required: true },
    fromMemberId: { type: String, required: true },
    toMemberId: { type: String, required: true },
    amountPaise: { type: Number, required: true },
    voidedAt: { type: Date, default: null },
  },
  { timestamps: true } // adds createdAt and updatedAt
);

// Listing a group's settlements, newest first.
settlementSchema.index({ groupId: 1, createdAt: -1 });

export const Settlement = mongoose.model("Settlement", settlementSchema);
