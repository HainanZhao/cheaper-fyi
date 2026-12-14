/**
 * FairPrice's public product feed (Google Merchant XML, ~84 MB, refreshed hourly)
 * carries current price, stock, title and image for the whole catalogue. One
 * download replaces thousands of product-page requests.
 *
 * `SCAN_FEED_URL` can override the location; tests use a small sample.
 */
import { ExtractError } from "./extract";

export const FEED_URL = "https://storage.googleapis.com/dev-martech-asia-southeast1-product-feed/db_product_catalog/store/combined/all_google_product_feed.xml";

export type FeedProduct = {
  price: number;
  regularPrice?: number;
  available: boolean;
  name: string;
  imageUrl?: string;
};

export type FeedIndex = Map<string, FeedProduct>;

/** Slug used by /product/<slug> URLs in the feed. */
export function feedSlug(url: string): string | null {
  try {
    const path = new URL(url).pathname.replace(/\/+$/, "");
    const m = path.match(/\/product\/([^/]+)$/);
    return m ? m[1].toLowerCase() : null;
  } catch {
    return null;
  }
}

const tag = (block: string, name: string) =>
  block.match(new RegExp(`<g:${name}>\\s*([\\s\\S]*?)\\s*</g:${name}>`, "i"))?.[1]
    ?.replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();

/** Parse feed XML into a slug -> product index. Chunk boundaries are preserved by the caller. */
export function parseFeed(xml: string): FeedIndex {
  const index: FeedIndex = new Map();
  for (const match of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const block = match[1];
    const link = tag(block, "link");
    if (!link) continue;
    const slug = feedSlug(link);
    if (!slug) continue;
    const priceRaw = tag(block, "price"); // e.g. "2.00 SGD"
    const price = Number.parseFloat(priceRaw?.replace(/[^0-9.]/g, "") ?? "");
    if (!Number.isFinite(price) || price <= 0) continue;
    const saleRaw = tag(block, "sale_price");
    const regular = saleRaw ? Number.parseFloat(saleRaw.replace(/[^0-9.]/g, "")) : NaN;
    const availability = (tag(block, "availability") ?? "").toLowerCase();
    index.set(slug, {
      price,
      regularPrice: Number.isFinite(regular) && regular > price ? regular : undefined,
      available: availability === "in stock" || availability === "in_stock" || availability === "available for order",
      name: tag(block, "title") ?? "",
      imageUrl: tag(block, "image_link"),
    });
  }
  return index;
}

/** Downloads the feed and returns the index. */
export async function loadFairPriceFeed(url = process.env.SCAN_FEED_URL || FEED_URL, timeoutMs = 180_000): Promise<FeedIndex> {
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; cheaper.fyi price checker; +https://cheaper.fyi)", Accept: "application/xml,text/xml,*/*" }, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok || !res.body) throw new ExtractError(`FairPrice feed returned HTTP ${res.status}`, "http_error");
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  const reader = res.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(decoder.decode(value, { stream: true }));
    }
  } finally {
    reader.releaseLock();
  }
  chunks.push(decoder.decode());
  return parseFeed(chunks.join(""));
}
