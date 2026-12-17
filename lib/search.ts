import { SearchIndex, type Listing } from "./search-index";
import type { Group } from "./data";
import { itemPopularity, popularity } from "./popularity";
import { publishedCatalogue } from "./catalogue";
import bundledPhotos from "../data/catalog-photos.json";
import { catalogPhoto, isPublicProduct } from "./catalog-photos";
import { getItems, latestValid, type Item } from "./data";
import { hasDb, query } from "./db";

export type SearchHit = {
  id: number;
  name: string;
  category: string;
  unit: string;
  price: number | null;
  retailer: string | null;
  observedAt: string | null;
  image: string | null;
};

export type SearchResult = {
  query: string;
  terms: string[];
  hits: SearchHit[];
  total: number;
  page: number;
  pages: number;
  perPage: number;
};

export const PER_PAGE = 24;

/** Split a query into lowercase terms, dropping punctuation and duplicates. */
export function searchTerms(raw: string): string[] {
  return [...new Set(
    raw
      .toLowerCase()
      .replace(/[^a-z0-9.\s-]/g, " ")
      .split(/\s+/)
      .filter((term) => term.length > 0),
  )].slice(0, 8);
}

export function matchesTerms(text: string, terms: string[]): boolean {
  const haystack = text.toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

type Row = {
  id: number;
  name: string;
  category: string;
  unit: string;
  price: number | null;
  retailer: string | null;
  observed_at: Date | string | null;
  image_source_url: string | null;
  image_hash: string | null;
  grp: Group;
  blob_url: string | null;
  source_url: string | null;
};

// Fallback until the first catalogue is published: one row per product, not the full history.
async function databaseListings(): Promise<Listing[]> {
  const sources = Object.entries(bundledPhotos).flatMap(([id, urls]) =>
    [urls].flat().map(url => ({ id: Number(id), url })));
  const rows = await query<Row>(
    `WITH bundle AS (
       SELECT * FROM jsonb_to_recordset($1::jsonb) AS b(id integer, url text)
     )
     SELECT i.id, i.name, i.category, i.unit, i.grp, o.price_sgd::float8 AS price,
            o.retailer, o.observed_at, o.source_url, p.blob_url, photo.image_hash, photo.image_source_url
       FROM items i
       JOIN LATERAL (
         SELECT method, source_url FROM observations
          WHERE item_id = i.id ORDER BY observed_at DESC LIMIT 1
       ) pin ON TRUE
       JOIN LATERAL (
         SELECT * FROM observations
          WHERE item_id = i.id AND NOT exclude_from_drops
            AND (pin.method IS NULL OR (method IS NOT NULL AND source_url = pin.source_url))
          ORDER BY observed_at DESC LIMIT 1
       ) o ON TRUE
       LEFT JOIN LATERAL (
         SELECT image_hash, image_source_url FROM observations
          WHERE item_id = i.id AND source_url = o.source_url
            AND (image_hash IS NOT NULL OR image_source_url IS NOT NULL)
          ORDER BY observed_at DESC LIMIT 1
       ) photo ON TRUE
       LEFT JOIN product_images p ON p.hash = photo.image_hash
      WHERE o.price_sgd > 0 AND o.source_url <> '' AND o.retailer <> ''
        AND (photo.image_hash IS NOT NULL OR photo.image_source_url IS NOT NULL
             OR EXISTS (SELECT FROM bundle WHERE id = i.id AND url = o.source_url))`,
    [JSON.stringify(sources)],
  );
  return rows.map(row => ({
    group: row.grp, popularity: popularity(row.id, row.source_url),
    id: row.id, name: row.name, category: row.category, unit: row.unit,
    price: row.price, retailer: row.retailer,
    observedAt: row.observed_at ? new Date(row.observed_at).toISOString() : null,
    image: row.blob_url || (row.image_source_url ? `/api/photo?u=${encodeURIComponent(row.image_source_url)}`
      : row.image_hash ? `/api/product-image/${row.image_hash}` : `/catalog/${row.id}.webp`),
  }));
}

function itemListings(items: Item[]): Listing[] {
  return items.filter(isPublicProduct).map(item => {
    const latest = latestValid(item)!;
    return {
      id: item.id, group: item.group, popularity: itemPopularity(item), name: item.name, category: item.category, unit: item.unit,
      price: latest.price, retailer: latest.retailer ?? null, observedAt: latest.observedAt,
      image: catalogPhoto(item, latest)?.src ?? null,
    };
  });
}

// Each warm process shares one build across concurrent search and suggestion
// requests. TTL bounds staleness on workers that did not receive revalidation.
type Snapshot = { index: SearchIndex; expires: number };
type IndexCache = { snapshot?: Snapshot; loading?: Promise<SearchIndex> };
const shared = globalThis as typeof globalThis & { cheaperSearchCache?: IndexCache };
const ttl = 5 * 60_000;
let bundledIndex: SearchIndex | undefined;
let published: { items: Item[]; index: SearchIndex } | undefined;

export function invalidateSearchIndex() {
  // Detach in-flight loads too, so an old scan can't overwrite the next one.
  shared.cheaperSearchCache = {};
}

async function currentIndex(): Promise<SearchIndex> {
  try {
    const catalogue = await publishedCatalogue();
    if (catalogue) {
      if (published?.items !== catalogue.items) {
        published = { items: catalogue.items, index: new SearchIndex(itemListings(catalogue.items)) };
      }
      return published.index;
    }
  } catch (error) {
    // Slightly old results beat an error page while storage is unreachable.
    if (!published) throw error;
    console.error("Published catalogue unavailable, searching the previous one:", error);
    return published.index;
  }
  if (!hasDb()) return bundledIndex ??= new SearchIndex(itemListings(getItems()));
  const cache: IndexCache = shared.cheaperSearchCache ??= {};
  const previous = cache.snapshot;
  if (previous && Date.now() < previous.expires) return previous.index;
  if (!cache.loading) {
    cache.loading = databaseListings().then(rows => {
      const index = new SearchIndex(rows);
      cache.snapshot = { index, expires: Date.now() + ttl };
      return index;
    }).finally(() => { cache.loading = undefined; });
  }
  return cache.loading;
}

async function results(query: string, rawPage: number, group?: Group): Promise<SearchResult> {
  const terms = searchTerms(query);
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  if (!group && !terms.length) return { query, terms, hits: [], total: 0, page: 1, pages: 0, perPage: PER_PAGE };
  const index = await currentIndex();
  const offset = (page - 1) * PER_PAGE;
  const { hits, total } = group ? index.basket(group, offset, PER_PAGE) : index.search(terms, offset, PER_PAGE);
  return { query, terms, hits, total, page, pages: Math.ceil(total / PER_PAGE), perPage: PER_PAGE };
}

export function searchCatalogue(rawQuery: string, rawPage = 1): Promise<SearchResult> {
  return results(rawQuery.trim(), rawPage);
}

export function searchByGroup(rawGroup: string, rawPage = 1): Promise<SearchResult> {
  return results("", rawPage, rawGroup === "durables" || rawGroup === "optional" ? rawGroup : "core");
}
