import { describe, expect, it } from "vitest";
import { claimedDiscount, priceDrop, type Item } from "../lib/data";
import { parseLazadaSearch } from "../lib/pricing/lazada";

const base = { name: "x", category: "Food", unit: "1kg", group: "core" as const, switchable: "switchable" as const };

describe("Lazada catalogue deals", () => {
  it("keeps in-stock items whose original price is above the current price", () => {
    const deals = parseLazadaSearch({
      mods: {
        listItems: [
          { itemId: 1, name: "Milk 1L", itemUrl: "//www.lazada.sg/products/milk-i1.html", price: "9.95", originalPrice: "12.50", inStock: true, image: "https://sg-live-01.slatic.net/p/1.jpg", sellerName: "Official" },
          { itemId: 2, name: "Not discounted", itemUrl: "//www.lazada.sg/products/x-i2.html", price: "5", originalPrice: "5", inStock: true },
          { itemId: 3, name: "Out of stock", itemUrl: "//www.lazada.sg/products/y-i3.html", price: "1", originalPrice: "10", inStock: false },
        ],
      },
    });
    expect(deals).toHaveLength(1);
    expect(deals[0]).toMatchObject({ itemId: "1", price: 9.95, originalPrice: 12.5, url: "https://www.lazada.sg/products/milk-i1.html", seller: "Official" });
  });

  it("shows a fresh seller claim separately and never as a tracked drop", () => {
    const at = new Date("2026-12-23T02:00:00Z").toISOString();
    const obs = { observedAt: at, price: 9.95, retailer: "Lazada", sourceUrl: "https://www.lazada.sg/products/milk-i1.html", method: "lazada", regularPrice: 12.5 };
    const item: Item = { ...base, id: 20001, history: [obs], latest: { observedAt: at, price: 9.95, retailer: "Lazada", sourceUrl: obs.sourceUrl } };
    const asOf = new Date("2026-12-23T12:00:00Z");
    expect(claimedDiscount(item, asOf)).toMatchObject({ high: 12.5, latest: 9.95 });
    expect(claimedDiscount(item, asOf)!.saving).toBeCloseTo(2.55);
    expect(priceDrop(item)).toBeNull();
    expect(claimedDiscount(item, new Date("2026-12-25T12:00:00Z"))).toBeNull();
  });
});
