import { describe, test, expect } from "vitest";
import { paymentLinesFor } from "../src/lib/payments.js";

const names = { A: "Asha", B: "Bela", C: "Chirag", D: "Dev" };
const nameOf = (id) => names[id];

const payments = [
  { fromMemberId: "B", toMemberId: "A", amountPaise: 3000 },
  { fromMemberId: "C", toMemberId: "A", amountPaise: 2050 },
];

describe("paymentLinesFor", () => {
  test("a member who pays is told whom and how much", () => {
    expect(paymentLinesFor("B", payments, nameOf)).toEqual(["Pays Asha ₹30.00"]);
  });

  test("a member who is paid is told by whom and how much, one line per payment", () => {
    expect(paymentLinesFor("A", payments, nameOf)).toEqual(["Gets ₹30.00 from Bela", "Gets ₹20.50 from Chirag"]);
  });

  test("a member in no payment has no lines", () => {
    expect(paymentLinesFor("D", payments, nameOf)).toEqual([]);
    expect(paymentLinesFor("A", [], nameOf)).toEqual([]);
  });
});
