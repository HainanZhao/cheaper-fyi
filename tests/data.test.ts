import { dailyDrops } from "../lib/digest";
import { describe, expect, it, vi } from "vitest";
import { priceReview, comparableHistory, daysSinceLatest, groupTotals, latestValid, loadItem, loadItems, majorDrops, priceDrop, shelfPriceDrop, topDropOn, type Item } from "../lib/data";
import * as db from "../lib/db";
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

it("ages the trusted price from today, not a newer rejected observation or the seed export", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-16T12:00:00Z"));
  vi.spyOn(db, "hasDb").mockReturnValue(false);
  try {
    const trusted = { observedAt: "2026-12-10T12:00:00Z", price: 8, retailer: "FairPrice", sourceUrl: "https://www.fairprice.com.sg/product/milk" };
    const rejected = { observedAt: "2026-12-14T12:00:00Z", price: 2, retailer: "Other shop", sourceUrl: "https://example.com/milk", excludeFromDrops: true };
    const item: Item = { ...base, id: 1, history: [trusted, rejected], latest: rejected };
    expect(daysSinceLatest(item)).toBe(6);
  } finally {
    vi.useRealTimers();
    vi.restoreAllMocks();
  }
});

describe("monthly basket totals", () => {
  it("spreads a 10-year appliance over 120 months", () => {
    expect(perMonth(18)).toBeCloseTo(1 / 120);
    const washer: Item = { ...base, id: 18, group: "durables", history: [obs(5, 600)], latest: { observedAt: "2026-12-05T00:30:00Z", price: 600, retailer: "GainCity", sourceUrl: "https://www.gaincity.com/x" } };
    expect(groupTotals([washer]).durables.total).toBeCloseTo(5);
  });
});

describe("featured price drop", () => {
  function checkedItem(id: number, day: number, price: number): Item {
    const sourceUrl = `https://www.fairprice.com.sg/product/${id}`;
    const latest = { ...obs(day, price), retailer: "FairPrice", sourceUrl };
    return { ...base, id, history: [obs(3, 10), latest], latest };
  }

  it("features the largest verified drop from the requested Singapore day", () => {
    const yesterday = checkedItem(1, 8, 4);
    const smaller = checkedItem(2, 9, 9);
    const larger = checkedItem(3, 9, 8);
    const drops = [yesterday, smaller, larger].flatMap((item) => priceDrop(item) ?? []);
    expect(topDropOn(drops, "2026-12-08T18:00:00Z")?.item.id).toBe(3);
    expect(topDropOn(drops, "2026-12-10T00:00:00Z")).toBeUndefined();
  });
});

it("shows a current single-item shelf discount without making it a tracked price drop", () => {
  const sourceUrl = "https://www.fairprice.com.sg/product/tiger-lager";
  const latest = { observedAt: "2026-12-10T00:30:00Z", price: 24.50, retailer: "FairPrice", sourceUrl };
  const offer = { ...latest, regularPrice: 27.46, note: "Buy 1 Tiger Lager Beer Can @ $24.50", method: "fairprice" };
  const item: Item = { ...base, id: 88, latest, history: [offer] };
  const asOf = new Date("2026-12-10T15:00:00Z");

  expect(shelfPriceDrop(item, asOf)).toMatchObject({ latest: 24.50, high: 27.46 });
  expect(priceDrop(item)).toBeNull();
  expect(shelfPriceDrop({ ...item, history: [{ ...offer, note: "Not counted: Buy 2 for $49" }] }, asOf)).toBeNull();
  expect(shelfPriceDrop({ ...item, history: [{ ...offer, excludeFromDrops: true }] }, asOf)).toBeNull();
  expect(shelfPriceDrop(item, new Date("2026-12-14T00:00:00Z"))).toBeNull();
});

it("uses the verified snapshot for a catalog item waiting for its first live observation", async () => {
  const row = { id: 91, name: "Tiger Lager Beer Carton", category: "Beer", unit: "24 × 320ml", grp: "optional", switchable: "switchable" };
  vi.spyOn(db, "hasDb").mockReturnValue(true);
  vi.spyOn(db, "query").mockImplementation(async (sql) => sql.includes("FROM items") ? [row] : []);
  try {
    expect(latestValid((await loadItem(91))!)?.price).toBe(54.80);
    expect(latestValid((await loadItems()).find(({ id }) => id === 91)!)?.price).toBe(54.80);
  } finally {
    vi.restoreAllMocks();
  }
});

describe("monthly saving", () => {
  it("multiplies the saving per purchase by purchases a month and ranks by it", async () => {
    const { monthlySaving, byMonthlySaving } = await import("../lib/data");
    const item = (id: number): Item => ({ ...base, id, history: [] });
    // Bought 3 times a month at S$10, now 20% off: S$2 × 3 = S$6 a month.
    const startedAt = new Date().toISOString();
    const frequent = { item: item(1), high: 10, latest: 8, pct: 20, saving: 2, startedAt };
    const oneOff = { item: item(2), high: 1000, latest: 900, pct: 10, saving: 100, startedAt };
    const usage = vi.spyOn(await import("../lib/usage"), "perMonth").mockImplementation((id) => (id === 1 ? 3 : 1 / 120));
    expect(monthlySaving(frequent)).toBeCloseTo(6);
    expect([oneOff, frequent].sort(byMonthlySaving)[0]).toBe(frequent);
    usage.mockRestore();
  });
});

describe("price level start", () => {
  it("walks back over the same price and stops at the previous level", async () => {
    const { priceLevelStart } = await import("../lib/data");
    const obs = (iso: string, price: number) => ({ observedAt: iso, price, sourceUrl: "https://www.fairprice.com.sg/product/x", method: "fairprice" as const });
    const item: Item = {
      ...base,
      id: 1,
      history: [
        obs("2026-12-01T00:00:00Z", 4),
        obs("2026-12-05T00:00:00Z", 5),
        obs("2026-12-10T00:00:00Z", 2.4),
        obs("2026-12-12T00:00:00Z", 2.4),
        obs("2026-12-13T00:00:00Z", 2.4),
      ],
    };
    expect(priceLevelStart(item)).toBe("2026-12-10T00:00:00Z");
  });
});

describe("brief price increases", () => {
  const shop = { retailer: "FairPrice", sourceUrl: "https://www.fairprice.com.sg/product/a", method: "fairprice" };
  function product(prices: number[]): Item {
    const history = prices.map((price, i) => ({ ...obs(i + 1, price), ...shop }));
    return { ...base, id: 1, history, latest: history.at(-1)! };
  }

  it("rejects a two-day bump even when an older high remains", () => {
    const item = product([14, 10, 13, 13, 10, 10]);
    expect(priceReview(item).reversal).toMatchObject({ days: 2, before: { price: 10 }, peak: { price: 13 }, after: { price: 10 } });
    expect(priceDrop(item)).toBeNull();
    expect(majorDrops([item])).toEqual([]);
    expect(dailyDrops([product([10, 13, 13, 10])], "2026-12-04")).toEqual([]);
  });

  it("only credits savings below the original price", () => {
    expect(priceDrop(product([10, 15, 14, 9]))).toMatchObject({ high: 10, saving: 1 });
  });

  it("requires continuous comparable observations", () => {
    for (const change of [{ excludeFromDrops: true }, { sourceUrl: "other" }, { retailer: "other" }]) {
      const item = product([10, 13, 10]);
      Object.assign(item.history[1], change);
      expect(priceReview(item).reversal).toBeUndefined();
    }
    const missing = product([10, 13, 13, 10]);
    missing.history.splice(2, 1);
    expect(priceReview(missing).reversal).toBeUndefined();
    expect(priceReview(product([10, 13, 13, 13, 13, 10])).reversal).toBeUndefined();
    expect(priceReview(product([10, 10.4, 10])).reversal).toBeUndefined();
  });
});

it("excludes both same-day spikes on item 14781 from badges and alerts", () => {
  const sourceUrl = "https://www.fairprice.com.sg/product/bcrs-life-pure-distilled-drinking-bottle-water-1-5l-13280984";
  const times = ["14T15:58:40", "14T16:18:45", "14T16:39:31", "14T17:06:11", "15T13:14:19", "15T17:06:05", "16T07:55:14"];
  const history = times.map((time, i) => ({
    observedAt: `2026-12-${time}Z`, price: [1, 1, 1, 3, 1, 2.6, 1][i],
    retailer: "FairPrice", sourceUrl, method: "fairprice",
  }));
  const item = { ...base, id: 14781, history, latest: history.at(-1)! };
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-16T12:00:00Z"));
  vi.spyOn(db, "hasDb").mockReturnValue(true);
  try {
    expect(priceReview(item).reversals.map(r => r.peak.price)).toEqual([3, 2.6]);
    expect(priceReview(item).high).toBeNull();
    expect(priceDrop(item)).toBeNull();
    expect(dailyDrops([item], "2026-12-16")).toEqual([]);
    history[5].method = "feed";
    expect(priceReview({ ...item, history: history.slice(-2) }).high).toBe(1);
  } finally {
    vi.useRealTimers();
    vi.restoreAllMocks();
  }
});

it("does not call a price that keeps bouncing between promo and regular a drop", () => {
  const sourceUrl = "https://www.fairprice.com.sg/product/bcrs-fuze-tea-flavoured-green-tea-bottle-drink-jasmine-500ml-13281327";
  // FairPrice's feed alternates between the Buy-1 promo and the shelf price.
  const prices = [3.3, 1.4, 3.2, 3.2, 1.4, 1.4, 3.2, 3.2, 1.4];
  const history = prices.map((price, i) => ({
    observedAt: `2026-12-${String(15 + Math.floor(i / 2)).padStart(2, "0")}T0${i % 2 ? 5 : 1}:06:00Z`,
    price, retailer: "FairPrice", sourceUrl, method: "feed",
  }));
  const item = { ...base, id: 14734, history, latest: history.at(-1)! };
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-23T06:00:00Z"));
  try {
    expect(priceReview(item).high).toBeNull();
    expect(priceDrop(item)).toBeNull();
    expect(majorDrops([item])).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});
