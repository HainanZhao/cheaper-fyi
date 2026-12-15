/**
 * Keyword search across the tracked catalogue. The catalogue is ~1,300 items, so
 * the database does the filtering (all terms must appear somewhere in the name,
 * category or unit) and ranks name matches above category matches. Without a
 * database it falls back to the bundled/in-memory items so local dev still works.
 */
import { catalogPhoto } from "./catalog-photos";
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
  blob_url: string | null;
};

const escapeRegex = (term: string) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

async function fromDb(terms: string[], phrase: string, page: number, mode: "word" | "substring"): Promise<{ hits: SearchHit[]; total: number }> {
  // Word-boundary matching keeps "rice" from matching every FairPrice item;
  // a phrase regex with optional spaces also catches compounds like "Airfryer".
  const words = terms.map((term) => `\\y${escapeRegex(term)}\\y`);
  const loosePhrase = `\\y${terms.map(escapeRegex).join("\\s*")}`;
  const substrings = terms.map((term) => `%${term}%`);
  const text = "(i.name || ' ' || i.category || ' ' || i.unit)";
  const where = mode === "word"
    ? `(${text} ~* ALL ($1::text[]) OR ${text} ILIKE ALL ($2::text[]))`
    : `${text} ILIKE ALL ($2::text[])`;
  const [countRow] = await query<{ count: string }>(`SELECT count(*) AS count FROM items i WHERE ${where}`, [words, substrings]);
  if (Number(countRow?.count ?? 0) === 0 && mode === "word") return { total: 0, hits: [] };
  const rows = await query<Row>(
    `SELECT i.id, i.name, i.category, i.unit,
            o.price_sgd::float8 AS price, o.retailer, o.observed_at, p.blob_url
       FROM items i
       LEFT JOIN LATERAL (
         SELECT price_sgd, retailer, observed_at, image_hash
           FROM observations
          WHERE item_id = i.id AND price_sgd > 0 AND NOT exclude_from_drops
          ORDER BY observed_at DESC
          LIMIT 1
       ) o ON TRUE
       LEFT JOIN product_images p ON p.hash = o.image_hash
      WHERE ${where}
      ORDER BY CASE WHEN i.name ~* $3 THEN 0 ELSE 1 END,
               CASE WHEN ${mode === "word" ? "i.name ~* ALL ($1::text[])" : "i.name ILIKE ALL ($2::text[])"} THEN 0 ELSE 1 END,
               CASE WHEN ${text} ~* ALL ($1::text[]) THEN 0 ELSE 1 END,
               length(i.name), i.name
      LIMIT $4 OFFSET $5`,
    [words, substrings, loosePhrase, PER_PAGE, (page - 1) * PER_PAGE],
  );
  return {
    total: Number(countRow?.count ?? 0),
    hits: rows.map((row) => ({
      id: row.id,
      name: row.name,
      category: row.category,
      unit: row.unit,
      price: row.price,
      retailer: row.retailer,
      observedAt: row.observed_at ? new Date(row.observed_at).toISOString() : null,
      image: row.blob_url,
    })),
  };
}

function fromMemory(terms: string[], phrase: string): SearchHit[] {
  const matching = getItems().filter((item) => matchesTerms(`${item.name} ${item.category} ${item.unit}`, terms));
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
    let { hits, total } = await fromDb(terms, phrase, page, "word");
    if (total === 0) ({ hits, total } = await fromDb(terms, phrase, page, "substring"));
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
    const all = getItems().filter((item) => item.group === group).map((item) => {
      const latest = latestValid(item);
      return {
        id: item.id, name: item.name, category: item.category, unit: item.unit,
        price: latest?.price ?? null, retailer: latest?.retailer ?? null,
        observedAt: latest?.observedAt ?? null, image: catalogPhoto(item, latest)?.src ?? null,
      } satisfies SearchHit;
    }).sort((a, b) => a.name.localeCompare(b.name));
    return { query: "", terms: [], hits: all.slice((page - 1) * PER_PAGE, page * PER_PAGE), total: all.length, page, pages: Math.ceil(all.length / PER_PAGE), perPage: PER_PAGE };
  }
  const [countRow] = await query<{ count: string }>("SELECT count(*) AS count FROM items WHERE grp = $1", [group]);
  const rows = await query<Row>(
    `SELECT i.id, i.name, i.category, i.unit,
            o.price_sgd::float8 AS price, o.retailer, o.observed_at, p.blob_url
       FROM items i
       LEFT JOIN LATERAL (
         SELECT price_sgd, retailer, observed_at, image_hash
           FROM observations
          WHERE item_id = i.id AND price_sgd > 0 AND NOT exclude_from_drops
          ORDER BY observed_at DESC LIMIT 1
       ) o ON TRUE
       LEFT JOIN product_images p ON p.hash = o.image_hash
      WHERE i.grp = $1
      ORDER BY i.name
      LIMIT $2 OFFSET $3`,
    [group, PER_PAGE, (page - 1) * PER_PAGE],
  );
  const total = Number(countRow?.count ?? 0);
  return {
    query: "", terms: [], total, page, pages: Math.ceil(total / PER_PAGE), perPage: PER_PAGE,
    hits: rows.map((row) => ({
      id: row.id, name: row.name, category: row.category, unit: row.unit,
      price: row.price, retailer: row.retailer,
      observedAt: row.observed_at ? new Date(row.observed_at).toISOString() : null,
      image: row.blob_url,
    })),
  };
}
