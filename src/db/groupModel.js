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
});

const groupSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, maxlength: MAX_NAME_LENGTH },
    members: { type: [memberSchema], default: [] },
  },
  { timestamps: true } // adds createdAt and updatedAt
);

export const Group = mongoose.model("Group", groupSchema);
