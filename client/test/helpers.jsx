// Shared by the component tests: sample data, a stand-in API, and a way to show the app.

import { vi } from "vitest";
import { render } from "@testing-library/react";
import App from "../src/App.jsx";
import { ApiError } from "../src/api/client.js";

export const ASHA = "a".repeat(24);
export const BELA = "b".repeat(24);
export const CHIRAG = "c".repeat(24);
export const GROUP_ID = "1".repeat(24);
export const EXPENSE_ID = "e".repeat(24);
export const SETTLEMENT_ID = "5".repeat(24);
export const USER_ID = "9".repeat(24);

// The logged-in user in most tests (not the same thing as a member of a group: a member is linked to a
// user only when the member's userId says so).
export const user = { id: USER_ID, email: "asha@example.com", displayName: "Asha", createdAt: "2026-10-01T09:00:00.000Z" };

export const group = {
  id: GROUP_ID,
  name: "Goa trip",
  members: [
    { id: ASHA, name: "Asha" },
    { id: BELA, name: "Bela" },
    { id: CHIRAG, name: "Chirag" },
  ],
  createdAt: "2026-10-01T10:00:00.000Z",
  updatedAt: "2026-10-01T10:00:00.000Z",
};

export function expense(changes = {}) {
  return {
    id: EXPENSE_ID,
    groupId: GROUP_ID,
    description: "Dinner",
    payerId: ASHA,
    totalPaise: 9000,
    shares: [
      { memberId: ASHA, amountPaise: 3000 },
      { memberId: BELA, amountPaise: 3000 },
      { memberId: CHIRAG, amountPaise: 3000 },
    ],
    version: 2,
    voided: false,
    voidedAt: null,
    createdAt: "2026-10-02T10:00:00.000Z",
    updatedAt: "2026-10-02T11:00:00.000Z",
    ...changes,
  };
}

export function settlement(changes = {}) {
  return {
    id: SETTLEMENT_ID,
    groupId: GROUP_ID,
    fromMemberId: BELA,
    toMemberId: ASHA,
    amountPaise: 2500,
    voided: false,
    voidedAt: null,
    createdAt: "2026-10-03T10:00:00.000Z",
    updatedAt: "2026-10-03T10:00:00.000Z",
    ...changes,
  };
}

export function apiError(status, code, message) {
  return new ApiError(status, code, message);
}

// A stand-in for the API client: every method is a spy that returns nothing useful until a
// test says what it should answer.
export function makeFakeApi() {
  return {
    // accounts: logged in as `user` unless a test says otherwise (getMe.mockRejectedValue(apiError(401, ...)))
    getMe: vi.fn().mockResolvedValue(user),
    register: vi.fn(),
    login: vi.fn(),
    logout: vi.fn().mockResolvedValue(undefined),
    listGroups: vi.fn().mockResolvedValue([]),
    createGroup: vi.fn(),
    getGroup: vi.fn(),
    addMember: vi.fn(),
    addMemberByEmail: vi.fn(),
    leaveGroup: vi.fn(),
    removeMember: vi.fn(),
    addBackMember: vi.fn(),
    hideGroup: vi.fn(),
    suggestCategory: vi.fn(),
    draftExpense: vi.fn(),
    deleteGroup: vi.fn(),
    getBalances: vi.fn(),
    getSuggestedPayments: vi.fn(),
    listExpenses: vi.fn(),
    createExpense: vi.fn(),
    getExpense: vi.fn(),
    updateExpense: vi.fn(),
    voidExpense: vi.fn(),
    listSettlements: vi.fn(),
    recordSettlement: vi.fn(),
    voidSettlement: vi.fn(),
  };
}

// A fake API whose five "load the group screen" methods answer with the given data.
export function makeGroupScreenApi({ balances, payments = [], expenses = [], settlements = [] } = {}) {
  const api = makeFakeApi();
  api.getGroup.mockResolvedValue(group);
  api.getBalances.mockResolvedValue(
    balances ?? [
      { memberId: ASHA, balancePaise: 6000 },
      { memberId: BELA, balancePaise: -3000 },
      { memberId: CHIRAG, balancePaise: -3000 },
    ]
  );
  api.getSuggestedPayments.mockResolvedValue(payments);
  api.listExpenses.mockResolvedValue(expenses);
  api.listSettlements.mockResolvedValue(settlements);
  return api;
}

// Shows the whole app at the given address (the part after "#").
export function renderApp(api, hash = "") {
  window.location.hash = hash;
  return render(<App api={api} />);
}

export function renderGroupScreen(api) {
  return renderApp(api, `#/groups/${GROUP_ID}`);
}
