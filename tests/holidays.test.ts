import { describe, expect, it } from "vitest";
import { activeHoliday } from "../lib/holidays";

const at = (iso: string) => activeHoliday(new Date(iso))?.id ?? null;

describe("holiday themes", () => {
  it("follows the Singapore calendar date", () => {
    expect(at("2026-11-30T15:59:00Z")).toBe(null); // 23:59 on 30 Nov in Singapore
    expect(at("2026-11-30T16:00:00Z")).toBe("christmas"); // 00:00 on 1 Dec in Singapore
    expect(at("2026-12-26T12:00:00Z")).toBe("christmas");
  });

  it("handles ranges that wrap past New Year", () => {
    expect(at("2026-12-31T04:00:00Z")).toBe("new-year");
    expect(at("2027-01-02T04:00:00Z")).toBe("new-year");
    expect(at("2027-01-03T04:00:00Z")).toBe(null);
  });

  it("runs lunar holidays around each year's date", () => {
    expect(at("2027-01-16T04:00:00Z")).toBe("cny"); // 21 days before 6 Feb
    expect(at("2027-02-20T04:00:00Z")).toBe("cny"); // 14 days after
    expect(at("2027-02-21T04:00:00Z")).toBe(null);
    expect(at("2028-01-05T04:00:00Z")).toBe("cny"); // 2028's date is 26 Jan
  });
});
