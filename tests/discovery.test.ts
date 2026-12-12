import { describe, expect, it } from "vitest";
import feeds from "../data/discovery.json";
import { discoveryCursor } from "../lib/pricing/discovery";

describe("discoveryCursor", () => {
  it("stays inside the feed list", () => {
    for (let day = 0; day < 400; day += 7) {
      const cursor = discoveryCursor(new Date(Date.UTC(2026, 0, 1 + day, 12)));
      expect(cursor).toBeGreaterThanOrEqual(0);
      expect(cursor).toBeLessThan(feeds.length);
    }
  });

  it("moves to a different feed on the next Singapore day", () => {
    const today = discoveryCursor(new Date("2026-12-12T17:00:00Z")); // 01:00 SGT on 13 Dec
    const tomorrow = discoveryCursor(new Date("2026-12-13T17:00:00Z"));
    expect(tomorrow).toBe((today + 1) % feeds.length);
  });

  it("uses the Singapore date, not UTC", () => {
    // 23:30 UTC on 12 Dec is already 07:30 SGT on 13 Dec.
    const lateUtc = discoveryCursor(new Date("2026-12-12T23:30:00Z"));
    const sameSgtDay = discoveryCursor(new Date("2026-12-13T06:00:00Z"));
    expect(lateUtc).toBe(sameSgtDay);
  });
});
