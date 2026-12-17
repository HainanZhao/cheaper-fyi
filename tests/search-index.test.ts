import { afterEach, describe, expect, it, vi } from "vitest";
import { SearchIndex, type Listing } from "../lib/search-index";
import { invalidateSearchIndex, searchCatalogue, searchByGroup } from "../lib/search";
import * as db from "../lib/db";

const listing = (name: string, id: number): Listing => ({
  name, id, group: "core", category: "Food", unit: "1.5L", price: 4,
  retailer: "Shop", observedAt: null, image: "/catalog/1.webp",
});

describe("catalogue index", () => {
  const index = new SearchIndex([
    listing("FairPrice Milk", 1), listing("Thai Rice", 2), listing("Rice", 3),
    listing("Airfryer", 4), listing("Milk Milk", 5), listing("Abc Bcd", 6),
  ]);
  it("ranks name prefixes above infixes and preserves totals on every page", () => {
    expect(index.search(["rice"], 0, 2).hits.map(hit => hit.id)).toEqual([3, 2]);
    expect(index.search(["rice"], 2, 2)).toMatchObject({ hits: [{ id: 1 }], total: 3 });
    expect(index.search(["rice"], 4, 2)).toEqual({ hits: [], total: 3 });
  });
  it("handles short and partial queries, repeated grams, phrases and literal sizes", () => {
    for (const term of ["m", "il", "ilk"]) expect(index.search([term], 0, 24).total).toBe(2);
    expect(index.search(["air", "fryer"], 0, 24).hits[0].id).toBe(4);
    expect(index.search(["1.5l", "food", "milk"], 0, 24).total).toBe(2);
    expect(index.search(["1.6l"], 0, 24).total).toBe(0);
    expect(index.search(["abcd"], 0, 24).total).toBe(0);
  });
  it("puts the product itself before products that only mention it", () => {
    const food = ["Rice cooker 1.8L", "Boxer Rice Wine", "Rice Vermicelli", "Royal Umbrella Thai Hom Mali Rice 5kg", "Songhe Fragrant Rice 10 KG", "Baby Lotion - Milk + Rice", "UHT milk 6x1L", "Milk Candy", "Farm Fresh Milk - Kurma"]
      .map((name, i) => listing(name, i + 1));
    const shelf = new SearchIndex([...food, { ...listing("Pet's Milk", 10), category: "Pet supplies" }]);
    expect(shelf.search(["rice"], 0, 24).hits.map(hit => hit.id).slice(0, 2).sort()).toEqual([4, 5]);
    expect(shelf.search(["rice"], 0, 24).total).toBe(6);
    expect(shelf.search(["milk"], 0, 24).hits.map(hit => hit.id).slice(0, 3)).toEqual([7, 9, 10]);
    const drinks = new SearchIndex([listing("Creamy Bubble Hair Color - Tea Brown", 1), { ...listing("KOI Peach Juice", 2), category: "Bubble tea" }]);
    expect(drinks.search(["bubble", "tea"], 0, 24).hits.map(hit => hit.id)).toEqual([2, 1]);
    expect(shelf.search(["rice", "wine"], 0, 24).hits[0].id).toBe(2);
  });
  it("bounds the cache and promotes recently read pages", () => {
    const first = index.search(["milk"], 0, 24);
    const second = index.search(["rice"], 0, 24);
    for (let i = 0; i < 254; i++) index.search([String(i)], 0, 24);
    expect(index.search(["milk"], 0, 24)).toBe(first);
    index.search(["bread"], 0, 24);
    expect(index.search(["rice"], 0, 24)).not.toBe(second);
  });
});

describe("database-backed search", () => {
  const row = { ...listing("Fresh milk", 1), grp: "core", observed_at: null };
  afterEach(() => {
    invalidateSearchIndex();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("shares one snapshot across simultaneous searches and baskets until expiry or invalidation", async () => {
    vi.useFakeTimers();
    vi.spyOn(db, "hasDb").mockReturnValue(true);
    const read = vi.spyOn(db, "query").mockResolvedValue([row]);
    const [a, b, c] = await Promise.all([searchCatalogue("milk"), searchCatalogue("Fresh"), searchByGroup("core")]);
    expect([a.total, b.total, c.total]).toEqual([1, 1, 1]);
    expect(read).toHaveBeenCalledTimes(1);
    read.mockResolvedValue([{ ...row, price: 2 }]);
    invalidateSearchIndex();
    expect((await searchCatalogue("MILK")).hits[0].price).toBe(2);
    expect(read).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(300001);
    await searchCatalogue("fresh");
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("retries after a failed initial read", async () => {
    vi.spyOn(db, "hasDb").mockReturnValue(true);
    vi.spyOn(db, "query").mockRejectedValueOnce(new Error("offline")).mockResolvedValue([row]);
    await expect(searchCatalogue("milk")).rejects.toThrow("offline");
    expect((await searchCatalogue("milk")).total).toBe(1);
  });
});
