import { describe, test, expect } from "vitest";
import { formatDate, formatDateTime } from "../src/lib/dates.js";

describe("formatDate", () => {
  test("is day, short month, year", () => {
    expect(formatDate("2026-10-14T15:46:18.000Z", "Asia/Kolkata")).toBe("14 Oct 2026");
    expect(formatDate("2026-01-05T10:00:00.000Z", "UTC")).toBe("5 Jan 2026");
  });

  test("the day is the one in the given time zone", () => {
    // 20:00 UTC on 14 October is already the 15th in India (UTC+5:30)
    expect(formatDate("2026-10-14T20:00:00.000Z", "Asia/Kolkata")).toBe("15 Oct 2026");
    expect(formatDate("2026-10-14T20:00:00.000Z", "UTC")).toBe("14 Oct 2026");
  });
});

describe("formatDateTime", () => {
  test("adds the time in 12-hour style", () => {
    expect(formatDateTime("2026-10-14T15:46:18.000Z", "Asia/Kolkata")).toBe("14 Oct 2026, 9:16 pm");
  });

  test("the time is the one in the given time zone, whichever zone the computer is in", () => {
    expect(formatDateTime("2026-10-14T15:46:18.000Z", "UTC")).toBe("14 Oct 2026, 3:46 pm");
    expect(formatDateTime("2026-10-14T15:46:18.000Z", "America/New_York")).toBe("14 Oct 2026, 11:46 am");
  });
});
