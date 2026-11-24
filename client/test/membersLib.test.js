import { describe, test, expect } from "vitest";
import { balancesToShow, isLeaderOf, memberForUser, membersStillIn, namesOfMembersWhoLeft } from "../src/lib/members.js";

const ME = { id: "9".repeat(24), displayName: "Asha" };
const group = {
  createdBy: ME.id,
  members: [
    { id: "a".repeat(24), name: "Asha", userId: ME.id, left: false },
    { id: "b".repeat(24), name: "Bela", userId: "d".repeat(24), left: true },
    { id: "c".repeat(24), name: "Chirag", userId: null, left: false },
    { id: "e".repeat(24), name: "Esha", userId: null, left: true },
  ],
};

describe("membersStillIn", () => {
  test("keeps the members who have not left, in order", () => {
    expect(membersStillIn(group).map((member) => member.name)).toEqual(["Asha", "Chirag"]);
  });

  test("members without a 'left' field (older data, test data) count as still in", () => {
    expect(membersStillIn({ members: [{ id: "x", name: "X" }] })).toHaveLength(1);
  });
});

describe("memberForUser", () => {
  test("finds the member linked to the user, even one who left", () => {
    expect(memberForUser(group, ME).name).toBe("Asha");
    expect(memberForUser(group, { id: "d".repeat(24) }).name).toBe("Bela");
  });

  test("is null for nobody logged in and for a user who is not in the group", () => {
    expect(memberForUser(group, null)).toBeNull();
    expect(memberForUser(group, { id: "f".repeat(24) })).toBeNull();
  });

  test("members who are only names (userId null) are nobody's member", () => {
    expect(memberForUser(group, { id: null })).toBeNull();
  });
});

describe("isLeaderOf", () => {
  test("is true only for the user who created the group", () => {
    expect(isLeaderOf(group, ME)).toBe(true);
    expect(isLeaderOf(group, { id: "d".repeat(24) })).toBe(false);
  });

  test("is false when nobody is logged in or the group has no creator", () => {
    expect(isLeaderOf(group, null)).toBe(false);
    expect(isLeaderOf({ ...group, createdBy: null }, ME)).toBe(false);
    expect(isLeaderOf({ members: [] }, ME)).toBe(false);
    expect(isLeaderOf({ createdBy: null, members: [] }, { id: null })).toBe(false); // null is not "the creator" of a group with no creator
  });
});

describe("namesOfMembersWhoLeft", () => {
  test("lists those named by the ids who left, in the group's order", () => {
    expect(namesOfMembersWhoLeft(group, ["e".repeat(24), "b".repeat(24), "a".repeat(24)])).toEqual(["Bela", "Esha"]);
  });

  test("is empty when everybody named is still in, or nobody is named", () => {
    expect(namesOfMembersWhoLeft(group, ["a".repeat(24), "c".repeat(24)])).toEqual([]);
    expect(namesOfMembersWhoLeft(group, [])).toEqual([]);
  });
});

describe("balancesToShow", () => {
  const balances = [
    { memberId: "a".repeat(24), balancePaise: 500 },
    { memberId: "b".repeat(24), balancePaise: 0 },
    { memberId: "c".repeat(24), balancePaise: 0 },
    { memberId: "e".repeat(24), balancePaise: -500 },
  ];

  test("hides a member who left and is settled, but keeps one who left with money outstanding", () => {
    expect(balancesToShow(group, balances).map((entry) => entry.memberId)).toEqual(["a".repeat(24), "c".repeat(24), "e".repeat(24)]);
  });

  test("keeps everybody who is still in the group, settled or not", () => {
    expect(balancesToShow({ members: group.members.map((member) => ({ ...member, left: false })) }, balances)).toHaveLength(4);
  });
});
