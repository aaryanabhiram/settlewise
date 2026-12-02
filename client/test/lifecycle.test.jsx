// Leaving a group, removing members, deleting, and what the screen shows once someone has left.
//
// The logged-in user is Asha. In most tests Bela has an account too (another user) and Chirag is only
// a name. `viewer` says whether Asha leads the group ("leader"), is an ordinary member ("member") or
// has left it ("left").

import { describe, test, expect } from "vitest";
import { screen, fireEvent, waitFor, within } from "@testing-library/react";
import {
  ASHA, BELA, CHIRAG, GROUP_ID,
  group as baseGroup, expense, settlement, apiError, makeFakeApi, makeGroupScreenApi, renderApp, renderGroupScreen, user,
} from "./helpers.jsx";

const OTHER_USER = "d".repeat(24);

function member(id, name, userId, left = false) {
  return { id, name, userId, left, leftAt: left ? "2026-10-05T10:00:00.000Z" : null, hidden: false };
}

// The group as the API sends it. `left` lists the ids of members who have left.
function lifecycleGroup({ viewer = "leader", left = [] } = {}) {
  return {
    ...baseGroup,
    createdBy: viewer === "leader" ? user.id : OTHER_USER,
    members: [
      member(ASHA, "Asha", user.id, viewer === "left" || left.includes(ASHA)),
      member(BELA, "Bela", OTHER_USER, left.includes(BELA)),
      member(CHIRAG, "Chirag", null, left.includes(CHIRAG)),
    ],
  };
}

function apiFor(group, screenData) {
  const api = makeGroupScreenApi(screenData);
  api.getGroup.mockResolvedValue(group);
  return api;
}

async function openGroup(api) {
  renderGroupScreen(api);
  await screen.findByRole("heading", { name: "Goa trip" });
}

function click(name) {
  fireEvent.click(screen.getByRole("button", { name }));
}

describe("what each person is offered", () => {
  test("the leader can delete the group, not leave it", async () => {
    await openGroup(apiFor(lifecycleGroup({ viewer: "leader" })));
    expect(screen.getByRole("button", { name: "Delete group" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Leave group" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove from my list" })).toBeNull();
  });

  test("an ordinary member can leave the group, not delete it, and cannot remove anybody", async () => {
    await openGroup(apiFor(lifecycleGroup({ viewer: "member" })));
    expect(screen.getByRole("button", { name: "Leave group" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Delete group" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Remove / })).toBeNull();
  });

  test("someone who left can only take the group off their list", async () => {
    await openGroup(apiFor(lifecycleGroup({ viewer: "left" })));
    expect(screen.getByText("You left this group. You can still read it, but not change it.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove from my list" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Leave group" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete group" })).toBeNull();
  });

  test("a group whose members are not linked to the user offers none of this", async () => {
    await openGroup(makeGroupScreenApi());
    for (const name of ["Delete group", "Leave group", "Remove from my list"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
  });
});

describe("leaving", () => {
  test("asks first; on yes it leaves and loads the group again", async () => {
    const member = lifecycleGroup({ viewer: "member" });
    const api = apiFor(member);
    api.leaveGroup.mockResolvedValue(member);
    await openGroup(api);

    click("Leave group");
    expect(api.leaveGroup).not.toHaveBeenCalled(); // only "Sure?" so far
    click("Yes, leave");

    await waitFor(() => expect(api.leaveGroup).toHaveBeenCalledWith(GROUP_ID));
    await waitFor(() => expect(api.getGroup).toHaveBeenCalledTimes(2));
  });

  test("answering No does nothing", async () => {
    const api = apiFor(lifecycleGroup({ viewer: "member" }));
    await openGroup(api);
    click("Leave group");
    click("No");
    expect(api.leaveGroup).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Leave group" })).toBeTruthy();
  });

  test("shows the server's reason when the balance is not zero, and stays in the group", async () => {
    const api = apiFor(lifecycleGroup({ viewer: "member" }));
    api.leaveGroup.mockRejectedValue(apiError(409, "conflict", "Asha is not settled up (owes ₹45.00); record the payments first"));
    await openGroup(api);

    click("Leave group");
    click("Yes, leave");

    expect((await screen.findByRole("alert")).textContent).toBe("Asha is not settled up (owes ₹45.00); record the payments first");
    expect(api.getGroup).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Leave group" })).toBeTruthy();
  });
});

describe("deleting the group", () => {
  test("asks first; on yes it deletes and returns to the list of groups", async () => {
    const api = apiFor(lifecycleGroup({ viewer: "leader" }));
    api.deleteGroup.mockResolvedValue({ deleted: true });
    await openGroup(api);

    click("Delete group");
    expect(api.deleteGroup).not.toHaveBeenCalled();
    click("Yes, delete for everyone");

    await waitFor(() => expect(api.deleteGroup).toHaveBeenCalledWith(GROUP_ID));
    expect(await screen.findByRole("heading", { name: "Your groups" })).toBeTruthy();
    expect(window.location.hash).toBe("#/");
  });

  test("a failure is shown and the group stays open", async () => {
    const api = apiFor(lifecycleGroup({ viewer: "leader" }));
    api.deleteGroup.mockRejectedValue(apiError(404, "not_found", "no group with id x"));
    await openGroup(api);
    click("Delete group");
    click("Yes, delete for everyone");
    expect((await screen.findByRole("alert")).textContent).toBe("no group with id x");
    expect(window.location.hash).toBe(`#/groups/${GROUP_ID}`);
  });
});

describe("someone who left", () => {
  test("takes the group off their list and returns to the list of groups", async () => {
    const api = apiFor(lifecycleGroup({ viewer: "left" }));
    api.hideGroup.mockResolvedValue({ hidden: true });
    await openGroup(api);

    click("Remove from my list");
    expect(api.hideGroup).not.toHaveBeenCalled();
    click("Yes, remove it");

    await waitFor(() => expect(api.hideGroup).toHaveBeenCalledWith(GROUP_ID));
    expect(await screen.findByRole("heading", { name: "Your groups" })).toBeTruthy();
    expect(window.location.hash).toBe("#/");
  });

  test("can read everything but is offered no way to change anything", async () => {
    const api = apiFor(lifecycleGroup({ viewer: "left" }), {
      payments: [{ fromMemberId: BELA, toMemberId: ASHA, amountPaise: 3000 }],
      // none of these names Asha, who left: only the "you left" rule can be what removes the buttons
      expenses: [expense({ payerId: BELA, shares: [{ memberId: BELA, amountPaise: 4500 }, { memberId: CHIRAG, amountPaise: 4500 }] })],
      settlements: [settlement({ fromMemberId: BELA, toMemberId: CHIRAG })],
    });
    await openGroup(api);

    expect(screen.getByText("Dinner")).toBeTruthy(); // the history is there
    expect(screen.getByRole("list", { name: "Recorded payments" })).toBeTruthy();
    expect(screen.getByText("Bela pays Asha ₹30.00")).toBeTruthy(); // a suggested payment is shown, but cannot be recorded

    for (const name of ["Add an expense", "Record a payment", "Record this payment", "Edit", "Void"]) {
      expect(screen.queryByRole("button", { name }), name).toBeNull();
    }
    expect(screen.queryByRole("form", { name: "Add a member" })).toBeNull();
    expect(screen.getByRole("button", { name: "History" })).toBeTruthy();
  });

  test("still sees the group in the list, marked, with only the people who are still in it", async () => {
    const api = makeFakeApi();
    api.listGroups.mockResolvedValue([lifecycleGroup({ viewer: "left", left: [BELA] })]);
    renderApp(api);

    const card = (await screen.findByRole("link", { name: "Goa trip" })).closest("li");
    expect(within(card).getByText("you left")).toBeTruthy();
    expect(within(card).getByText("Chirag")).toBeTruthy();
    expect(within(card).queryByText(/Bela/)).toBeNull();
    expect(card.querySelectorAll(".avatar")).toHaveLength(1); // Chirag only: Asha and Bela left
  });

  test("a group the user has not left carries no mark in the list", async () => {
    const api = makeFakeApi();
    api.listGroups.mockResolvedValue([lifecycleGroup({ viewer: "member" })]);
    renderApp(api);
    await screen.findByRole("link", { name: "Goa trip" });
    expect(screen.queryByText("you left")).toBeNull();
  });
});

describe("the leader and the members", () => {
  test("the leader can remove everybody except themself; each button names the person", async () => {
    await openGroup(apiFor(lifecycleGroup({ viewer: "leader" })));
    expect(screen.getByRole("button", { name: "Remove Bela" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove Chirag" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove Asha" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Add back / })).toBeNull(); // nobody has left
  });

  test("removing asks first, then removes that member and loads the group again", async () => {
    const api = apiFor(lifecycleGroup({ viewer: "leader" }));
    api.removeMember.mockResolvedValue(lifecycleGroup({ viewer: "leader", left: [BELA] }));
    await openGroup(api);

    click("Remove Bela");
    expect(api.removeMember).not.toHaveBeenCalled();
    click("Yes, remove");

    await waitFor(() => expect(api.removeMember).toHaveBeenCalledWith(GROUP_ID, BELA));
    await waitFor(() => expect(api.getGroup).toHaveBeenCalledTimes(2));
  });

  test("while a removal is running, the other member buttons wait", async () => {
    const api = apiFor(lifecycleGroup({ viewer: "leader" }));
    api.removeMember.mockReturnValue(new Promise(() => {})); // never answers
    await openGroup(api);
    expect(screen.getByRole("button", { name: "Remove Chirag" }).disabled).toBe(false);

    click("Remove Bela");
    click("Yes, remove");

    await waitFor(() => expect(api.removeMember).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole("button", { name: "Remove Chirag" }).disabled).toBe(true));
  });

  test("while an add-back is running, the other member buttons wait", async () => {
    const api = apiFor(lifecycleGroup({ viewer: "leader", left: [BELA, CHIRAG] }));
    api.addBackMember.mockReturnValue(new Promise(() => {})); // never answers
    await openGroup(api);
    expect(screen.getByRole("button", { name: "Add back Chirag" }).disabled).toBe(false);

    click("Add back Bela");

    await waitFor(() => expect(api.addBackMember).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole("button", { name: "Add back Chirag" }).disabled).toBe(true));
  });

  test("shows the server's reason when the member is not settled up", async () => {
    const api = apiFor(lifecycleGroup({ viewer: "leader" }));
    api.removeMember.mockRejectedValue(apiError(409, "conflict", "Bela is not settled up (owes ₹30.00); record the payments first"));
    await openGroup(api);
    click("Remove Bela");
    click("Yes, remove");
    expect((await screen.findByRole("alert")).textContent).toBe("Bela is not settled up (owes ₹30.00); record the payments first");
  });

  test("members who left are marked (left), and the leader can add them back", async () => {
    const api = apiFor(lifecycleGroup({ viewer: "leader", left: [CHIRAG] }));
    api.addBackMember.mockResolvedValue(lifecycleGroup({ viewer: "leader" }));
    await openGroup(api);

    const chips = within(screen.getByRole("list", { name: "Members" }));
    const chirag = chips.getByText("Chirag").closest("li");
    expect(chirag.textContent).toContain("(left)");
    expect(chirag.className).toContain("left");
    expect(chips.getByText("Asha").closest("li").className).not.toContain("left");
    expect(within(chirag).queryByRole("button", { name: "Remove Chirag" })).toBeNull();

    fireEvent.click(within(chirag).getByRole("button", { name: "Add back Chirag" }));
    await waitFor(() => expect(api.addBackMember).toHaveBeenCalledWith(GROUP_ID, CHIRAG));
    await waitFor(() => expect(api.getGroup).toHaveBeenCalledTimes(2));
  });

  test("an ordinary member sees who left but cannot add them back", async () => {
    await openGroup(apiFor(lifecycleGroup({ viewer: "member", left: [CHIRAG] })));
    const chips = within(screen.getByRole("list", { name: "Members" }));
    expect(chips.getByText("Chirag").closest("li").textContent).toContain("(left)");
    expect(screen.queryByRole("button", { name: /^Add back / })).toBeNull();
  });

  test("the heading counts only the members who are still in the group", async () => {
    await openGroup(apiFor(lifecycleGroup({ viewer: "leader", left: [CHIRAG] })));
    expect(screen.getByText("2 members")).toBeTruthy();
    expect(screen.queryByText("3 members")).toBeNull();
  });
});

describe("a member who left disappears from the choices for new records", () => {
  test("the new-expense form offers only members who are still in", async () => {
    await openGroup(apiFor(lifecycleGroup({ viewer: "leader", left: [CHIRAG] })));
    click("Add an expense");

    const payer = screen.getByLabelText("Paid by");
    expect(within(payer).getAllByRole("option").map((option) => option.textContent)).toEqual(["Asha", "Bela"]);
    expect(screen.getByRole("checkbox", { name: "Asha" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Bela" })).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: "Chirag" })).toBeNull();
  });

  test("the new-expense form starts with a payer and participants who are still in, even when the first member left", async () => {
    const ordered = {
      ...lifecycleGroup({ viewer: "leader" }),
      members: [member(BELA, "Bela", OTHER_USER, true), member(ASHA, "Asha", user.id), member(CHIRAG, "Chirag", null)],
    };
    const api = apiFor(ordered);
    api.createExpense.mockResolvedValue(expense());
    await openGroup(api);
    click("Add an expense");

    expect(screen.getByLabelText("Paid by").value).toBe(ASHA);
    expect(screen.getByRole("checkbox", { name: "Asha" }).checked).toBe(true);
    expect(screen.getByRole("checkbox", { name: "Chirag" }).checked).toBe(true);

    // what is saved must agree with what is shown: the payer is Asha, not the first member (who left)
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Taxi" } });
    fireEvent.change(screen.getByLabelText("Amount (₹)"), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "Add expense" }));
    await waitFor(() => expect(api.createExpense).toHaveBeenCalledTimes(1));
    expect(api.createExpense).toHaveBeenCalledWith(GROUP_ID, {
      description: "Taxi",
      payerId: ASHA,
      totalPaise: 10000,
      shares: [{ memberId: ASHA, amountPaise: 5000 }, { memberId: CHIRAG, amountPaise: 5000 }],
      category: "Other",
    });
  });

  test("the new-payment form offers only members who are still in", async () => {
    await openGroup(apiFor(lifecycleGroup({ viewer: "leader", left: [CHIRAG] })));
    click("Record a payment");

    const form = within(screen.getByRole("form", { name: "Record a payment" }));
    for (const label of ["From", "To"]) {
      expect(within(form.getByLabelText(label)).getAllByRole("option").map((option) => option.textContent)).toEqual(["Asha", "Bela"]);
    }
  });

  test("the edit form of an expense offers only members who are still in", async () => {
    const taxi = expense({ description: "Taxi", shares: [{ memberId: ASHA, amountPaise: 4500 }, { memberId: BELA, amountPaise: 4500 }] });
    await openGroup(apiFor(lifecycleGroup({ viewer: "leader", left: [CHIRAG] }), { expenses: [taxi] }));
    click("Edit");
    expect(screen.queryByRole("checkbox", { name: "Chirag" })).toBeNull();
    expect(screen.getByRole("checkbox", { name: "Bela" })).toBeTruthy();
  });
});

describe("records that name someone who left are frozen", () => {
  const taxi = expense({
    id: "f".repeat(24),
    description: "Taxi",
    totalPaise: 9000,
    shares: [{ memberId: ASHA, amountPaise: 4500 }, { memberId: BELA, amountPaise: 4500 }],
  });

  test("an expense that names them cannot be edited or voided, and says why; the others can", async () => {
    const dinner = expense(); // Asha, Bela and Chirag
    await openGroup(apiFor(lifecycleGroup({ viewer: "leader", left: [CHIRAG] }), { expenses: [dinner, taxi] }));

    const dinnerRow = screen.getByText("Dinner").closest("li");
    expect(within(dinnerRow).queryByRole("button", { name: "Edit" })).toBeNull();
    expect(within(dinnerRow).queryByRole("button", { name: "Void" })).toBeNull();
    expect(within(dinnerRow).getByText("Cannot be changed: Chirag left the group.")).toBeTruthy();
    expect(within(dinnerRow).getByRole("button", { name: "History" })).toBeTruthy();

    const taxiRow = screen.getByText("Taxi").closest("li");
    expect(within(taxiRow).getByRole("button", { name: "Edit" })).toBeTruthy();
    expect(within(taxiRow).getByRole("button", { name: "Void" })).toBeTruthy();
    expect(within(taxiRow).queryByText(/Cannot be changed/)).toBeNull();
  });

  test("an expense that was paid by someone who left is frozen too", async () => {
    const paidByChirag = expense({ description: "Snacks", payerId: CHIRAG, shares: [{ memberId: ASHA, amountPaise: 9000 }] });
    await openGroup(apiFor(lifecycleGroup({ viewer: "leader", left: [CHIRAG] }), { expenses: [paidByChirag] }));
    const row = screen.getByText("Snacks").closest("li");
    expect(within(row).queryByRole("button", { name: "Edit" })).toBeNull();
  });

  test("a voided expense is not described as frozen (it cannot be changed anyway)", async () => {
    const voided = expense({ voided: true, voidedAt: "2026-10-04T10:00:00.000Z" });
    await openGroup(apiFor(lifecycleGroup({ viewer: "leader", left: [CHIRAG] }), { expenses: [voided] }));
    expect(screen.queryByText(/Cannot be changed/)).toBeNull();
  });

  test("a payment that names them (as payer or as receiver) cannot be voided; one between members who are in can", async () => {
    const fromChirag = settlement({ id: "6".repeat(24), fromMemberId: CHIRAG, toMemberId: ASHA, amountPaise: 1000 });
    const toChirag = settlement({ id: "8".repeat(24), fromMemberId: BELA, toMemberId: CHIRAG, amountPaise: 500 });
    const between = settlement({ id: "7".repeat(24), fromMemberId: BELA, toMemberId: ASHA, amountPaise: 2000 });
    await openGroup(apiFor(lifecycleGroup({ viewer: "leader", left: [CHIRAG] }), { settlements: [fromChirag, toChirag, between] }));

    const rows = within(screen.getByRole("list", { name: "Recorded payments" })).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).queryByRole("button", { name: "Void" })).toBeNull();
    expect(within(rows[1]).queryByRole("button", { name: "Void" })).toBeNull();
    expect(within(rows[2]).getByRole("button", { name: "Void" })).toBeTruthy();
  });
});

describe("balances of people who left", () => {
  test("a member who left and is settled is not shown among the balances", async () => {
    const api = apiFor(lifecycleGroup({ viewer: "leader", left: [CHIRAG] }), {
      balances: [{ memberId: ASHA, balancePaise: 0 }, { memberId: BELA, balancePaise: 0 }, { memberId: CHIRAG, balancePaise: 0 }],
    });
    await openGroup(api);
    const cards = within(screen.getByRole("list", { name: "Balances" }));
    expect(cards.getByText("Asha")).toBeTruthy();
    expect(cards.queryByText("Chirag")).toBeNull();
  });

  test("a member who left with money outstanding is still shown, so it is not hidden", async () => {
    const api = apiFor(lifecycleGroup({ viewer: "leader", left: [CHIRAG] }), {
      balances: [{ memberId: ASHA, balancePaise: 3000 }, { memberId: BELA, balancePaise: 0 }, { memberId: CHIRAG, balancePaise: -3000 }],
    });
    await openGroup(api);
    expect(within(screen.getByRole("list", { name: "Balances" })).getByText("Chirag")).toBeTruthy();
  });
});
