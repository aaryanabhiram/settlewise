// How a group is stored in MongoDB.
//
// One document per group, with its members embedded as an array of small
// sub-documents. A group is small and bounded (see MAX_MEMBERS_PER_GROUP in
// groupRepository.js) and members only make sense inside their group, so one
// document keeps a group and its members consistent in a single write.
//
// Each member gets its own _id (an ObjectId). The rest of the application
// refers to a member by the string form of that id.

import mongoose from "mongoose";
import { MAX_NAME_LENGTH } from "../names.js";

const memberSchema = new mongoose.Schema({
  name: { type: String, required: true, maxlength: MAX_NAME_LENGTH },
  // lower-case form of the name; used to refuse two members with the same name
  nameKey: { type: String, required: true, maxlength: MAX_NAME_LENGTH },
  // the account this member is, or null for a person who is only a name in the group
  // (someone who does not use the application)
  userId: { type: mongoose.Schema.Types.ObjectId, default: null },
  // when the member left the group (or was removed from it), or null while they are in it. A
  // member who left stays in the list: the expenses and payments they took part in still name them.
  leftAt: { type: Date, default: null },
  // true once a member who left has taken the group off their own list
  hidden: { type: Boolean, default: false },
});

const groupSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, maxlength: MAX_NAME_LENGTH },
    members: { type: [memberSchema], default: [] },
    // the account that created the group (the future group leader), or null for a group
    // that was created without one
    createdBy: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true } // adds createdAt and updatedAt
);

// "the groups this account belongs to" is the question asked most often
groupSchema.index({ "members.userId": 1 });

export const Group = mongoose.model("Group", groupSchema);
