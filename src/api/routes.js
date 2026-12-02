// The routes for groups, expenses and settlements. Each handler reads the request, makes sure the
// caller is allowed to touch what it names (access.js), calls one repository function and sends
// the result as JSON. Validation and rules live in the repositories; the handlers only
// translate between HTTP and function calls. Handlers are async and simply throw: Express 5
// passes a rejected promise to the error handler.
//
// Everything here is behind the login check (app.js), so `req.user` is always the logged-in user.
// Reading needs membership (groupForMember); changing needs a member who is still in the group
// (groupForActiveMember and its relatives). Leaving, removing, deleting and taking a group off
// one's list check their own rules (lifecycle.js, db/groupDeletion.js).
//
// Lists are returned inside an object ({ "groups": [...] }) so that fields can
// be added later without breaking clients.

import express from "express";

import { createGroup, hideGroupForUser, listGroups } from "../db/groupRepository.js";
import { deleteGroupAndRecords } from "../db/groupDeletion.js";
import { createExpense, listExpenses, updateExpense, voidExpense } from "../db/expenseRepository.js";
import { recordSettlement, listSettlements, voidSettlement } from "../db/settlementRepository.js";
import { getGroupBalances, getSuggestedPayments } from "../db/groupBalances.js";
import { addPersonToGroup } from "../membership.js";
import { addBackMember, leaveGroup, removeMember } from "../lifecycle.js";
import { AppError, ErrorCode } from "../errors.js";
import { memberOfUser } from "../memberRules.js";
import {
  expenseForActiveMember,
  expenseForMember,
  groupForActiveMember,
  groupForMember,
  settlementForActiveMember,
} from "./access.js";
import { bodyOf, limitFrom, includeVoidedFrom } from "./requestParsing.js";

// `suggestions` answers the suggestion routes; `suggestionLimiter` limits how often one user asks.
export function createRouter({ suggestions, suggestionLimiter }) {
  const router = express.Router();

  // Counts one request for the caller, or refuses it with 429 and how long to wait.
  function limitSuggestions(req, res) {
    const waitMs = suggestionLimiter.take(req.user.id);
    if (waitMs > 0) {
      res.set("Retry-After", String(Math.ceil(waitMs / 1000)));
      throw new AppError(ErrorCode.RATE_LIMITED, "too many suggestions; wait a moment and try again");
    }
  }

  // ----- groups and members -----

  // The creator becomes the first member; `memberNames` names the other people (it may be left out).
  router.post("/groups", async (req, res) => {
    const body = bodyOf(req);
    const group = await createGroup(body.name, body.memberNames, req.user);
    res.status(201).location(`/groups/${group.id}`).json(group);
  });

  // Only the groups the caller is a member of.
  router.get("/groups", async (req, res) => {
    const groups = await listGroups(limitFrom(req.query), req.user.id);
    res.json({ groups });
  });

  router.get("/groups/:groupId", async (req, res) => {
    res.json(await groupForMember(req.user.id, req.params.groupId));
  });

  // The body is { "name": "..." } for a person without an account, or { "email": "..." } for
  // someone who has registered.
  router.post("/groups/:groupId/members", async (req, res) => {
    await groupForActiveMember(req.user.id, req.params.groupId);
    const group = await addPersonToGroup(req.params.groupId, bodyOf(req));
    res.status(201).json(group);
  });

  // The caller leaves the group (allowed when their balance is zero). They can still read it.
  router.post("/groups/:groupId/leave", async (req, res) => {
    await groupForMember(req.user.id, req.params.groupId);
    res.json(await leaveGroup(req.params.groupId, req.user.id));
  });

  // The group's leader removes another member (allowed when that member's balance is zero).
  router.post("/groups/:groupId/members/:memberId/remove", async (req, res) => {
    await groupForMember(req.user.id, req.params.groupId);
    res.json(await removeMember(req.params.groupId, req.params.memberId, req.user.id));
  });

  // The group's leader brings back a member who left or was removed.
  router.post("/groups/:groupId/members/:memberId/add-back", async (req, res) => {
    await groupForMember(req.user.id, req.params.groupId);
    res.json(await addBackMember(req.params.groupId, req.params.memberId, req.user.id));
  });

  // Someone who left takes the group off their own list; the others keep it.
  router.post("/groups/:groupId/hide", async (req, res) => {
    await groupForMember(req.user.id, req.params.groupId);
    await hideGroupForUser(req.params.groupId, req.user.id);
    res.json({ hidden: true });
  });

  // The group's leader deletes the group, with all its expenses and payments, for everybody.
  router.delete("/groups/:groupId", async (req, res) => {
    await groupForMember(req.user.id, req.params.groupId);
    await deleteGroupAndRecords(req.params.groupId, req.user.id);
    res.json({ deleted: true });
  });

  // ----- suggestions for the expense form (see docs/suggestions.md) -----

  // Body { "description": "..." } -> { category, source } ("model" or "fallback").
  router.post("/groups/:groupId/suggestions/category", async (req, res) => {
    const body = bodyOf(req);
    await groupForActiveMember(req.user.id, req.params.groupId);
    limitSuggestions(req, res);
    res.json(await suggestions.suggestCategory(body.description));
  });

  // Body { "text": "dinner 900 with Bela" } -> a draft expense for the form (nothing is saved).
  router.post("/groups/:groupId/suggestions/draft", async (req, res) => {
    const body = bodyOf(req);
    const group = await groupForActiveMember(req.user.id, req.params.groupId);
    limitSuggestions(req, res);
    const members = group.members.filter((member) => !member.left).map((member) => ({ id: member.id, name: member.name }));
    const me = memberOfUser(group, req.user.id);
    res.json(await suggestions.draftExpense({ text: body.text, members, meId: me === null ? null : me.id }));
  });

  // ----- balances (worked out from the stored records) -----

  router.get("/groups/:groupId/balances", async (req, res) => {
    await groupForMember(req.user.id, req.params.groupId);
    res.json({ balances: await getGroupBalances(req.params.groupId) });
  });

  router.get("/groups/:groupId/suggested-payments", async (req, res) => {
    await groupForMember(req.user.id, req.params.groupId);
    res.json({ payments: await getSuggestedPayments(req.params.groupId) });
  });

  // ----- expenses -----

  router.post("/groups/:groupId/expenses", async (req, res) => {
    await groupForActiveMember(req.user.id, req.params.groupId);
    const expense = await createExpense(req.params.groupId, bodyOf(req));
    res.status(201).location(`/expenses/${expense.id}`).json(expense);
  });

  router.get("/groups/:groupId/expenses", async (req, res) => {
    await groupForMember(req.user.id, req.params.groupId);
    const expenses = await listExpenses(req.params.groupId, {
      limit: limitFrom(req.query),
      includeVoided: includeVoidedFrom(req.query),
    });
    res.json({ expenses });
  });

  router.get("/expenses/:expenseId", async (req, res) => {
    res.json(await expenseForMember(req.user.id, req.params.expenseId));
  });

  // The body is the new content of the expense plus "expectedVersion": the
  // version the client was looking at. A stale version is answered with 409.
  router.put("/expenses/:expenseId", async (req, res) => {
    const body = bodyOf(req);
    await expenseForActiveMember(req.user.id, req.params.expenseId);
    res.json(await updateExpense(req.params.expenseId, body.expectedVersion, body));
  });

  router.post("/expenses/:expenseId/void", async (req, res) => {
    const body = bodyOf(req);
    await expenseForActiveMember(req.user.id, req.params.expenseId);
    res.json(await voidExpense(req.params.expenseId, body.expectedVersion));
  });

  // ----- settlements -----

  router.post("/groups/:groupId/settlements", async (req, res) => {
    await groupForActiveMember(req.user.id, req.params.groupId);
    const settlement = await recordSettlement(req.params.groupId, bodyOf(req));
    res.status(201).location(`/settlements/${settlement.id}`).json(settlement);
  });

  router.get("/groups/:groupId/settlements", async (req, res) => {
    await groupForMember(req.user.id, req.params.groupId);
    const settlements = await listSettlements(req.params.groupId, {
      limit: limitFrom(req.query),
      includeVoided: includeVoidedFrom(req.query),
    });
    res.json({ settlements });
  });

  router.post("/settlements/:settlementId/void", async (req, res) => {
    await settlementForActiveMember(req.user.id, req.params.settlementId);
    res.json(await voidSettlement(req.params.settlementId));
  });

  return router;
}
