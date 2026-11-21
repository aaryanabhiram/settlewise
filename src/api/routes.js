// The routes for groups, expenses and settlements. Each handler reads the request, makes sure the
// caller is allowed to touch what it names (access.js), calls one repository function and sends
// the result as JSON. Validation and rules live in the repositories; the handlers only
// translate between HTTP and function calls. Handlers are async and simply throw: Express 5
// passes a rejected promise to the error handler.
//
// Everything here is behind the login check (app.js), so `req.user` is always the logged-in user.
//
// Lists are returned inside an object ({ "groups": [...] }) so that fields can
// be added later without breaking clients.

import express from "express";

import { createGroup, listGroups } from "../db/groupRepository.js";
import { createExpense, listExpenses, updateExpense, voidExpense } from "../db/expenseRepository.js";
import { recordSettlement, listSettlements, voidSettlement } from "../db/settlementRepository.js";
import { getGroupBalances, getSuggestedPayments } from "../db/groupBalances.js";
import { addPersonToGroup } from "../membership.js";
import { expenseForMember, groupForMember, settlementForMember } from "./access.js";
import { bodyOf, limitFrom, includeVoidedFrom } from "./requestParsing.js";

export function createRouter() {
  const router = express.Router();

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
    await groupForMember(req.user.id, req.params.groupId);
    const group = await addPersonToGroup(req.params.groupId, bodyOf(req));
    res.status(201).json(group);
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
    await groupForMember(req.user.id, req.params.groupId);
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
    await expenseForMember(req.user.id, req.params.expenseId);
    res.json(await updateExpense(req.params.expenseId, body.expectedVersion, body));
  });

  router.post("/expenses/:expenseId/void", async (req, res) => {
    const body = bodyOf(req);
    await expenseForMember(req.user.id, req.params.expenseId);
    res.json(await voidExpense(req.params.expenseId, body.expectedVersion));
  });

  // ----- settlements -----

  router.post("/groups/:groupId/settlements", async (req, res) => {
    await groupForMember(req.user.id, req.params.groupId);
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
    await settlementForMember(req.user.id, req.params.settlementId);
    res.json(await voidSettlement(req.params.settlementId));
  });

  return router;
}
