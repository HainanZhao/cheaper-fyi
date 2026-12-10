import { describe, expect, it } from "vitest";
import { comparableHistory, groupTotals, latestValid, majorDrops, type Item } from "../lib/data";
import { perMonth } from "../lib/usage";

const base = { name: "x", category: "Food", unit: "1kg", group: "core" as const, switchable: "switchable" as const };
const obs = (day: number, price: number, extra: object = {}) => ({ observedAt: `2026-12-0${day}T00:30:00Z`, price, ...extra });

describe("comparableHistory", () => {
  it("only compares prices from the same pinned page once the scan takes over", () => {
    const item: Item = {
      ...base, id: 34,
      history: [obs(3, 12), obs(4, 12), obs(5, 6, { method: "fairprice", sourceUrl: "https://www.fairprice.com.sg/product/a" })],
      latest: { observedAt: "2026-12-05T00:30:00Z", price: 6, retailer: "FairPrice", sourceUrl: "https://www.fairprice.com.sg/product/a" },
    };
    expect(comparableHistory(item)).toHaveLength(1);
    // The old S$12 blog price must not turn into a 50% "deal".
    expect(majorDrops([item])).toHaveLength(0);
  });

  it("skips flagged prices when picking the latest trusted one", () => {
    const item: Item = { ...base, id: 4, history: [obs(3, 7.95), obs(4, 11.8, { excludeFromDrops: true })] };
    expect(latestValid(item)?.price).toBe(7.95);
  });
});

describe("monthly basket totals", () => {
  it("spreads a 10-year appliance over 120 months", () => {
    expect(perMonth(18)).toBeCloseTo(1 / 120);
    const washer: Item = { ...base, id: 18, group: "durables", history: [obs(5, 600)], latest: { observedAt: "2026-12-05T00:30:00Z", price: 600, retailer: "GainCity", sourceUrl: "https://www.gaincity.com/x" } };
    expect(groupTotals([washer]).durables.total).toBeCloseTo(5);
  });
});
