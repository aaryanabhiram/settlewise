import { describe, test, expect } from "vitest";
import { AVATAR_COLOUR_COUNT, avatarColourIndex, initialOf } from "../src/lib/avatars.js";

describe("avatarColourIndex", () => {
  test("is the same every time for the same id", () => {
    expect(avatarColourIndex("0123456789abcdef01234567")).toBe(avatarColourIndex("0123456789abcdef01234567"));
  });

  test("is always a valid colour number", () => {
    for (let n = 0; n < 500; n++) {
      const id = n.toString(16).padStart(24, "0");
      const index = avatarColourIndex(id);
      expect(Number.isInteger(index)).toBe(true);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(index).toBeLessThan(AVATAR_COLOUR_COUNT);
    }
  });

  test("ids that differ only in their last character get different colours (members of one group)", () => {
    const prefix = "6acfa3ca7578965ea28abad";
    const colours = ["0", "1", "2", "3", "4", "5", "6", "7"].map((last) => avatarColourIndex(prefix + last));
    expect(new Set(colours).size).toBe(8);
  });

  test("ids that differ only in an early character can get different colours too", () => {
    const tail = "0123456789abcdef0123456";
    const colours = "0123456789abcdef".split("").map((first) => avatarColourIndex(first + tail));
    expect(new Set(colours).size).toBeGreaterThan(1);
  });

  test("uses every colour over many ids", () => {
    const used = new Set();
    for (let n = 0; n < 200; n++) {
      used.add(avatarColourIndex(n.toString(16).padStart(24, "0")));
    }
    expect(used.size).toBe(AVATAR_COLOUR_COUNT);
  });
});

describe("initialOf", () => {
  test("is the first letter, in capitals", () => {
    expect(initialOf("asha")).toBe("A");
    expect(initialOf("Bela")).toBe("B");
  });

  test("ignores spaces before the name", () => {
    expect(initialOf("   chirag")).toBe("C");
  });

  test("works for names that do not start with a Latin letter, including characters outside the basic range", () => {
    expect(initialOf("आशा")).toBe("आ");
    expect(initialOf("😀 Dev")).toBe("😀");
  });

  test("an empty name gives a question mark", () => {
    expect(initialOf("")).toBe("?");
    expect(initialOf("   ")).toBe("?");
  });
});
