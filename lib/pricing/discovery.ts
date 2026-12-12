import config from "../../data/discovery.json";
import type { Group } from "../data";
import { query } from "../db";
import { checkSource, searchFairPrice, type CheckResult, type SourceConfig } from "./check";
import { downloadProductImage, productImageUrl } from "./images";
import { ExtractError } from "./extract";

const searches = config as { search: string; match: string[]; category: string; group: Group }[];
const RETAILER = "FairPrice";
const MAX_PER_RUN = 3;
const MAX_CHECKS_PER_SEARCH = 3;

export function fairPriceProductKey(url: string): string | null {
  try {
    const page = new URL(url);
    if (page.hostname !== "www.fairprice.com.sg" && page.hostname !== "fairprice.com.sg") return null;
    const slug = page.pathname.match(/^\/product\/([^/]+)\/?$/)?.[1]?.toLowerCase();
    if (!slug) return null;
    const sku = slug.match(/(?:^|-)(\d{6,})$/)?.[1];
    return sku ? `fairprice:sku:${sku}` : `fairprice:slug:${slug}`;
  } catch {
    return null;
  }
}

type Candidate = {
  key: string;
  category: string;
  group: Group;
  result: Extract<CheckResult, { ok: true }>;
  image: Awaited<ReturnType<typeof downloadProductImage>> & { url: string };
};

/**
 * Which discovery feed to start from today. Rotating by Singapore date means one
 * busy feed can't starve the rest, and each run covers a different category.
 */
export function discoveryCursor(date = new Date()): number {
  if (searches.length === 0) return 0;
  const sgtDays = Math.floor((date.getTime() + 8 * 60 * 60 * 1000) / 86_400_000);
  return ((sgtDays % searches.length) + searches.length) % searches.length;
}

export async function discoverProducts(knownUrls: Iterable<string>, cursor = 0) {
  const known = new Set(Array.from(knownUrls, fairPriceProductKey));
  const products: Candidate[] = [];
  const failures: { search: string; error: string }[] = [];

  for (let i = 0; i < searches.length && products.length < MAX_PER_RUN; i++) {
    const feed = searches[(cursor + i) % searches.length];
    try {
      const candidates = await searchFairPrice(feed.search);
      let checked = 0;
      for (const { url, extracted } of candidates) {
        const key = fairPriceProductKey(url);
        if (!key || known.has(key) || !extracted.available || !feed.match.every((term) => extracted.name.toLowerCase().includes(term))) continue;
        if (checked >= MAX_CHECKS_PER_SEARCH) break;
        known.add(key);
        checked++;
        const result = await checkSource({ itemId: 0, retailer: RETAILER, url, match: [extracted.name] }, null);
        if (!result.ok) {
          if (result.kind === "blocked") throw new ExtractError(result.error, result.kind);
          continue;
        }
        if (!Number.isFinite(result.price) || result.price <= 0 || result.extracted.currency !== "SGD" || result.excludeFromDrops) continue;
        const imageUrl = result.extracted.imageUrl && productImageUrl(result.url, result.extracted.imageUrl);
        if (!imageUrl) continue;
        try {
          const image = { ...await downloadProductImage(imageUrl), url: imageUrl };
          products.push({ key, category: feed.category, group: feed.group, result, image });
          break;
        } catch (error) {
          failures.push({ search: feed.search, error: error instanceof Error ? error.message : String(error) });
        }
      }
    } catch (error) {
      failures.push({ search: feed.search, error: error instanceof Error ? error.message : String(error) });
      if (error instanceof ExtractError && error.kind === "blocked") break;
    }
  }
  return { products, failures };
}

export async function loadDiscoveredSources(): Promise<SourceConfig[]> {
  const rows = await query<{ item_id: number; retailer: string; url: string; product_name: string }>(
    "SELECT item_id, retailer, url, product_name FROM discovered_sources ORDER BY item_id",
  );
  return rows.map((row) => ({ itemId: row.item_id, retailer: row.retailer, url: row.url, match: [row.product_name] }));
}

export async function saveDiscoveredProduct({ key, category, group, result, image }: Candidate, observedAt: Date) {
  // The identity row wins once even if scheduled and manual scans overlap.
  // Its deferred foreign key allows creation of the item and first observation in one statement.
  const [saved] = await query<{ item_id: number }>(
    `WITH source AS (
       INSERT INTO discovered_sources (product_key, retailer, url, product_name) VALUES ($1,$2,$3,$4)
       ON CONFLICT (product_key) DO NOTHING RETURNING item_id
     ), item AS (
       INSERT INTO items (id, name, category, unit, grp, switchable)
       SELECT item_id, $4, $5, 'each', $6, 'switchable' FROM source RETURNING id
     ), photo AS (
       INSERT INTO product_images (hash, content_type, data)
       SELECT $7,$8,$9 FROM item ON CONFLICT (hash) DO NOTHING
     )
     INSERT INTO observations (item_id, observed_at, price_sgd, retailer, source_url, method, note, image_hash, image_source_url, regular_price_sgd)
     SELECT id,$10,$11,$2,$3,$12,$13,$7,$14,$15 FROM item
     RETURNING item_id`,
    [key, result.retailer, result.url, result.extracted.name, category, group, image.hash, image.type,
      image.data, observedAt.toISOString(), result.price, result.extracted.method, result.note ?? null, image.url, result.regularPrice ?? null],
  );
  return saved?.item_id;
}
