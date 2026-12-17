import { expect, it, vi } from "vitest";
import { byPopularity, dealScore, popularity, skuOf } from "../lib/popularity";
import { SearchIndex, type Listing } from "../lib/search-index";
import { pageProducts } from "../scripts/popularity";

vi.mock("../data/popularity.json", () => ({ default: { updated: "2026-12-17", fairprice: {
  "13111322": [1853, 4.7, 1], "13000001": [40, 4.5, 3], "13000002": [0, 0, 1], "13000003": [40, 4.5, 60],
} } }));

const url = (sku: string) => `https://www.fairprice.com.sg/product/some-item-${sku}`;
const item = (id: number, sku: string) => ({ id, latest: { sourceUrl: url(sku) } });

it("finds the product number in reworded slugs, bare numbers and URLs", () => {
  expect(skuOf("royal-umbrella-rice-13111322")).toBe("13111322");
  expect(skuOf("13110985")).toBe("13110985");
  expect(skuOf(url("13111322") + "/")).toBe("13111322");
  expect(skuOf("rice-5kg")).toBeNull();
});

it("scores by reviews, then shelf position, and keeps unknown items last", () => {
  expect(popularity(10001, url("13111322"))).toBeGreaterThan(0.95);
  expect(byPopularity([item(1e4, "19999999"), item(10002, "13000003"), item(10003, "13000002"), item(10004, "13000001"), item(10005, "13111322")]).map(i => i.id))
    .toEqual([10005, 10004, 10002, 10003, 10000]);
  expect(popularity(10001, "https://www.decathlon.sg/p/mat-13111322")).toBe(0);
});

it("gives hand-picked staples and shop bestsellers a head start without capping real demand", () => {
  expect(popularity(8)).toBe(0.6);
  expect(popularity(115)).toBe(0.5);
  expect(popularity(4, url("13111322"))).toBeGreaterThan(0.95);
});

it("prefers a good deal on a popular item to a slightly deeper one on an unknown item", () => {
  const rice = { pct: 25, item: item(10001, "13111322") };
  expect(dealScore(rice)).toBeGreaterThan(dealScore({ pct: 50, item: item(10002, "19999999") }));
  expect(dealScore(rice)).toBeLessThan(dealScore({ pct: 50, item: item(10003, "13000001") }));
});

it("shows popular products first in search and baskets, after matching what was searched for", () => {
  const listing = (id: number, name: string, popularity: number): Listing => ({
    id, name, popularity, group: "core", category: "Food", unit: "each", price: 1, retailer: "Shop", observedAt: null, image: null,
  });
  const index = new SearchIndex([listing(1, "Plain Rice", 0), listing(2, "Royal Umbrella Fragrant Rice", 1), listing(3, "Rice Crackers", 0.9)]);
  expect(index.search(["rice"], 0, 24).hits.map(hit => hit.id)).toEqual([2, 1, 3]);
  const shelf = new SearchIndex([
    listing(1, "Horse Oil Shampoo", 0), listing(2, "Curl Shampoo", 0), listing(3, "Dry Shampoo", 0),
    { ...listing(4, "Shampoo 650ml", 0.6), category: "Other" }, { ...listing(5, "Dog Shampoo", 0.1), category: "Pet supplies" },
  ]);
  expect(shelf.search(["shampoo"], 0, 24).hits.map(hit => hit.id)).toEqual([4, 3, 2, 1, 5]);
  expect(index.basket("core", 0, 24).hits.map(hit => hit.id)).toEqual([2, 3, 1]);
  expect(index.basket("core", 0, 1).hits[0]).not.toHaveProperty("popularity");
});

it("reads products from a shop page in shelf order", () => {
  const product = (slug: string) => ({ slug, name: slug, reviews: null });
  expect(pageProducts({ layouts: [{ value: { product: [product("a-1"), product("b-2")] } }, { banner: { slug: "x" } }] }).map(p => p.slug)).toEqual(["a-1", "b-2"]);
});
