import { describe, expect, it } from "vitest";
import { feedSlug, parseFeed } from "../lib/pricing/feed";

describe("parseFeed", () => {
  const sample = `<rss><channel>
    <item><g:id>1</g:id><g:title>Farm Fresh Milk 1L</g:title><g:availability>in stock</g:availability><g:price>2.50 SGD</g:price><g:image_link>https://media.nedigital.sg/x.jpg</g:image_link><g:link>https://www.fairprice.com.sg/product/farm-fresh-milk-1l-123</g:link></item>
    <item><g:id>2</g:id><g:title>Old Bread</g:title><g:availability>out of stock</g:availability><g:price>1.20 SGD</g:price><g:link>https://www.fairprice.com.sg/product/old-bread-456</g:link></item>
  </channel></rss>`;

  it("indexes products by slug with price and stock", () => {
    const index = parseFeed(sample);
    expect(index.size).toBe(2);
    expect(index.get("farm-fresh-milk-1l-123")).toMatchObject({ price: 2.5, available: true, name: "Farm Fresh Milk 1L" });
    expect(index.get("old-bread-456")).toMatchObject({ price: 1.2, available: false });
  });

  it("extracts the product slug from feed links", () => {
    expect(feedSlug("https://www.fairprice.com.sg/product/farm-fresh-milk-1l-123")).toBe("farm-fresh-milk-1l-123");
    expect(feedSlug("https://www.fairprice.com.sg/product/farm-fresh-milk-1l-123/")).toBe("farm-fresh-milk-1l-123");
    expect(feedSlug("https://www.fairprice.com.sg/category/household")).toBeNull();
  });
});
