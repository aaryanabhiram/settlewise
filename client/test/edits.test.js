import { describe, test, expect } from "vitest";
import { describeEdits } from "../src/lib/edits.js";

describe("describeEdits", () => {
  test("a new expense (version 1) has nothing to say", () => {
    expect(describeEdits(1)).toBe("");
  });

  test("version 2 means edited once", () => {
    expect(describeEdits(2)).toBe("edited");
  });

  test("later versions say how many times", () => {
    expect(describeEdits(3)).toBe("edited 2 times");
    expect(describeEdits(10)).toBe("edited 9 times");
  });

  test("a version below 1 (which the API never sends) also says nothing", () => {
    expect(describeEdits(0)).toBe("");
  });
});
