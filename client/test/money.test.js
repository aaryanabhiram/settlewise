import { describe, test, expect } from "vitest";
import { parseAmountText, paiseToAmountText, describeBalance, formatPaise, AMOUNT_HELP } from "../src/lib/money.js";

describe("parseAmountText", () => {
  test("accepts whole rupees and one or two decimals", () => {
    const cases = [["12", 1200], ["12.5", 1250], ["12.50", 1250], ["0.05", 5], ["0", 0], ["  45.00  ", 4500], ["90071992547409.91", Number.MAX_SAFE_INTEGER]];
    for (const [text, paise] of cases) {
      expect(parseAmountText(text)).toEqual({ ok: true, paise });
    }
  });

  test("never goes through floating point: 19.99 is exactly 1999 paise", () => {
    expect(parseAmountText("19.99")).toEqual({ ok: true, paise: 1999 });
    expect(parseAmountText("0.29")).toEqual({ ok: true, paise: 29 });
  });

  test("refuses everything the server's parser refuses, with one helpful message", () => {
    for (const text of ["", " ", "abc", "12.", ".5", "1.234", "-5", "+5", "1,000", "1e3", "007", "12 50", "₹12", "90071992547409.92"]) {
      expect(parseAmountText(text)).toEqual({ ok: false, message: AMOUNT_HELP });
    }
  });
});

describe("paiseToAmountText", () => {
  test("turns paise back into text a user could type", () => {
    expect(paiseToAmountText(1250)).toBe("12.50");
    expect(paiseToAmountText(5)).toBe("0.05");
    expect(paiseToAmountText(0)).toBe("0.00");
    expect(paiseToAmountText(10000)).toBe("100.00");
  });

  test("round trips with parseAmountText", () => {
    for (const paise of [0, 1, 99, 100, 101, 123456789, Number.MAX_SAFE_INTEGER]) {
      expect(parseAmountText(paiseToAmountText(paise))).toEqual({ ok: true, paise });
    }
  });
});

describe("describeBalance", () => {
  test("positive means is owed, negative means owes, zero means settled; always in relation to the group", () => {
    expect(describeBalance(6000)).toEqual({ kind: "owed", text: "is owed ₹60.00 by the group" });
    expect(describeBalance(-3050)).toEqual({ kind: "owes", text: "owes the group ₹30.50" });
    expect(describeBalance(0)).toEqual({ kind: "settled", text: "is settled" });
  });
});

test("formatPaise is the server's formatter", () => {
  expect(formatPaise(1250)).toBe("₹12.50");
});
