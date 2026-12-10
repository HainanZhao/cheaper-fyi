import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ExtractError, extractFairPrice, extractJsonLd, extractShopify, fpSearchResults } from "../lib/pricing/extract";

// Fixtures are real FairPrice pages (10 Dec 2026) trimmed to the fields the reader uses.
const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const SEARA = "https://www.fairprice.com.sg/product/seara-frozen-chicken-breast-1kg-13178140";
const HS = "https://www.fairprice.com.sg/product/head-shoulders-shampoo-cool-menthol-720ml-13010508";

describe("FairPrice reader", () => {
  it("counts a single-item promo and keeps the shelf price", () => {
    const x = extractFairPrice(fixture("fairprice-single-promo.html"), SEARA);
    expect(x).toMatchObject({ name: "Seara Frozen Chicken Breast 1kg", price: 6.95, regularPrice: 7.29, currency: "SGD", available: true });
    expect(x.promo).toMatch(/Buy 1/);
  });

  it("ignores multi-buy and spend-X offers", () => {
    const x = extractFairPrice(fixture("fairprice-multibuy.html"), HS);
    expect(x.price).toBe(14);
    expect(x.promo).toMatch(/^Not counted: Any 2 for/);
  });

  it("flags a layout change when the two price fields disagree", () => {
    const html = fixture("fairprice-single-promo.html").replace('"price": "6.95"', '"price": "3.10"');
    expect(() => extractFairPrice(html, SEARA)).toThrowError(expect.objectContaining({ kind: "layout_changed" }));
  });

  it("flags a layout change when the product data is missing", () => {
    const html = fixture("fairprice-single-promo.html").replace(/"storeSpecificData"/, '"somethingElse"');
    expect(() => extractFairPrice(html, SEARA)).toThrowError(ExtractError);
  });

  it("lists search results with page URLs", () => {
    const results = fpSearchResults(fixture("fairprice-search.html"));
    expect(results.length).toBeGreaterThan(3);
    for (const r of results) {
      expect(r.url).toMatch(/^https:\/\/www\.fairprice\.com\.sg\/product\//);
      expect(r.extracted.price).toBeGreaterThan(0);
    }
  });
});

describe("JSON-LD reader", () => {
  it("tolerates raw newlines inside strings (real FairPrice quirk)", () => {
    const x = extractJsonLd(fixture("fairprice-single-promo.html"));
    expect(x).toMatchObject({ price: 6.95, currency: "SGD", available: true, method: "json-ld" });
  });

  it("refuses pages with several prices", () => {
    const html = `<script type="application/ld+json">{"@type":"Product","name":"X","offers":[{"price":"1"},{"price":"2"}]}</script>`;
    expect(() => extractJsonLd(html)).toThrowError(expect.objectContaining({ kind: "needs_variant" }));
  });

  it("picks one named offer off a multi-offer ticket page", () => {
    const html = `<script type="application/ld+json">{"@type":"Product","name":"Universal Studios Singapore One-Day Ticket","offers":[{"@type":"Offer","name":"Adult Ticket - Non-peak","price":"76","priceCurrency":"SGD","availability":"https://schema.org/InStock"},{"@type":"Offer","name":"Child Ticket - Non-peak","price":"69","priceCurrency":"SGD","availability":"https://schema.org/InStock"}]}</script>`;
    expect(extractJsonLd(html, "Adult Ticket - Non-peak")).toMatchObject({ price: 76, currency: "SGD", available: true, method: "json-ld" });
    expect(() => extractJsonLd(html, "Senior Ticket")).toThrowError(expect.objectContaining({ kind: "needs_variant" }));
  });
});

describe("Shopify reader", () => {
  const product = (variants: object[]) => JSON.stringify({ title: "RT35 2-Door Fridge", variants });
  const v = (id: number, title: string, price: number) => ({ id, title, price, compare_at_price: null, available: true });

  it("reads a single-variant product in dollars", () => {
    expect(extractShopify(product([v(1, "Default Title", 79900)]))).toMatchObject({ name: "RT35 2-Door Fridge", price: 799 });
  });

  it("asks for a variant when a page sells several models, listing them", () => {
    expect(() => extractShopify(product([v(11, "9k", 1000), v(12, "12k", 2000)]))).toThrowError(/11 \(9k\), 12 \(12k\)/);
  });

  it("uses the pinned variant", () => {
    expect(extractShopify(product([v(11, "9k", 100000), v(12, "12k", 200000)]), 12).price).toBe(2000);
  });
});
