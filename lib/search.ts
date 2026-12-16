/**
 * Keyword search across the tracked catalogue. The catalogue is ~1,300 items, so
 * the database does the filtering (all terms must appear somewhere in the name,
 * category or unit) and ranks name matches above category matches. Without a
 * database it falls back to the bundled/in-memory items so local dev still works.
 */
import bundledPhotos from "../data/catalog-photos.json";
import { catalogPhoto, isPublicProduct } from "./catalog-photos";
import { getItems, latestValid } from "./data";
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
  total: string;
  blob_url: string | null;
};

const escapeRegex = (term: string) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Apply the photo and price requirements before counting or paging. The same
// query serves suggestions, full-text results and baskets.
async function fromDb(terms: string[], page: number, group?: string) {
  const words = terms.map(term => `\\y${escapeRegex(term)}\\y`);
  const phrase = `\\y${terms.map(escapeRegex).join("\\s*")}`;
  const sources = Object.entries(bundledPhotos).flatMap(([id, urls]) =>
    [urls].flat().map(url => ({ id: Number(id), url })));
  const rows = await query<Row>(
    `WITH bundle AS (
       SELECT * FROM jsonb_to_recordset($1::jsonb) AS b(id integer, url text)
     )
     SELECT i.id, i.name, i.category, i.unit, o.price_sgd::float8 AS price,
            o.retailer, o.observed_at, p.blob_url, photo.image_hash, photo.image_source_url,
            count(*) OVER () AS total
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
             OR EXISTS (SELECT FROM bundle WHERE id = i.id AND url = o.source_url))
        AND ($2::text IS NULL OR i.grp = $2)
        AND (i.name || ' ' || i.category || ' ' || i.unit) ILIKE ALL ($3::text[])
      ORDER BY CASE WHEN $2 IS NOT NULL THEN 0 WHEN i.name ~* $4 THEN 0
                    WHEN i.name ~* ALL ($5::text[]) THEN 1 ELSE 2 END,
               CASE WHEN $2 IS NULL THEN length(i.name) END, i.name, i.id
      LIMIT $6 OFFSET $7`,
    [JSON.stringify(sources), group ?? null, terms.map(t => `%${t}%`), phrase, words, PER_PAGE, (page - 1) * PER_PAGE],
  );
  return {
    total: Number(rows[0]?.total ?? 0),
    hits: rows.map(row => ({
      id: row.id, name: row.name, category: row.category, unit: row.unit,
      price: row.price, retailer: row.retailer,
      observedAt: row.observed_at ? new Date(row.observed_at).toISOString() : null,
      image: row.blob_url || (row.image_source_url ? `/api/photo?u=${encodeURIComponent(row.image_source_url)}`
        : row.image_hash ? `/api/product-image/${row.image_hash}` : `/catalog/${row.id}.webp`),
    })),
  };
}

function fromMemory(terms: string[], phrase: string): SearchHit[] {
  const matching = getItems().filter(isPublicProduct).filter((item) => matchesTerms(`${item.name} ${item.category} ${item.unit}`, terms));
  const scored = matching.map((item) => {
    const latest = latestValid(item);
    const name = item.name.toLowerCase();
    const score = name.includes(phrase) ? 0 : terms.every((term) => name.includes(term)) ? 1 : 2;
    return {
      score,
      hit: {
        id: item.id,
        name: item.name,
        category: item.category,
        unit: item.unit,
        price: latest?.price ?? null,
        retailer: latest?.retailer ?? null,
        observedAt: latest?.observedAt ?? null,
        image: catalogPhoto(item, latest)?.src ?? null,
      } satisfies SearchHit,
    };
  });
  return scored.sort((a, b) => a.score - b.score || a.hit.name.length - b.hit.name.length || a.hit.name.localeCompare(b.hit.name)).map((entry) => entry.hit);
}

export async function searchCatalogue(rawQuery: string, rawPage = 1): Promise<SearchResult> {
  const queryText = rawQuery.trim();
  const terms = searchTerms(queryText);
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  if (terms.length === 0) return { query: queryText, terms, hits: [], total: 0, page: 1, pages: 0, perPage: PER_PAGE };

  const phrase = terms.join(" ");
  if (hasDb()) {
    const { hits, total } = await fromDb(terms, page);
    return { query: queryText, terms, hits, total, page, pages: Math.ceil(total / PER_PAGE), perPage: PER_PAGE };
  }
  const all = fromMemory(terms, phrase);
  const total = all.length;
  return {
    query: queryText,
    terms,
    hits: all.slice((page - 1) * PER_PAGE, page * PER_PAGE),
    total,
    page,
    pages: Math.ceil(total / PER_PAGE),
    perPage: PER_PAGE,
  };
}


/** Every public item in a basket, for the homepage "see all" links. */
export async function searchByGroup(rawGroup: string, rawPage = 1): Promise<SearchResult> {
  const group = rawGroup === "durables" || rawGroup === "optional" ? rawGroup : "core";
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  if (!hasDb()) {
    const all = getItems().filter(isPublicProduct).filter((item) => item.group === group).map((item) => {
      const latest = latestValid(item);
      return {
        id: item.id, name: item.name, category: item.category, unit: item.unit,
        price: latest?.price ?? null, retailer: latest?.retailer ?? null,
        observedAt: latest?.observedAt ?? null, image: catalogPhoto(item, latest)?.src ?? null,
      } satisfies SearchHit;
    }).sort((a, b) => a.name.localeCompare(b.name));
    return { query: "", terms: [], hits: all.slice((page - 1) * PER_PAGE, page * PER_PAGE), total: all.length, page, pages: Math.ceil(all.length / PER_PAGE), perPage: PER_PAGE };
  }
  const { hits, total } = await fromDb([], page, group);
  return { query: "", terms: [], hits, total, page, pages: Math.ceil(total / PER_PAGE), perPage: PER_PAGE };
}
