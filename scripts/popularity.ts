/**
 * Refreshes data/popularity.json: `npm run popularity`
 *
 * FairPrice sorts each category page by popularity and shows review counts. Walk
 * the category tree once, politely, and keep both signals per SKU. Popularity moves
 * slowly, so running this every month or so is enough.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { load } from "cheerio";
import { skuOf } from "../lib/popularity";

const UA = "Mozilla/5.0 (compatible; cheaper.fyi price checker; +https://cheaper.fyi)";
const ORIGIN = "https://www.fairprice.com.sg";
const FILE = "data/popularity.json";
const ROOTS = ["rice-noodles-cooking-ingredients", "household", "baby-child-toys", "dairy-chilled-eggs", "fruits-vegetables", "meat-seafood", "frozen", "bakery",
  "drinks", "beverages", "snacks-confectionery", "beauty-personal-care", "health-wellness", "pet-supplies", "food-cupboard", "beer-wine-spirits", "electronics", "electrical-lifestyle", "kitchen-dining"];
const MAX_PAGES = 600;
const DELAY_MS = 1100;

type Product = { slug: string; reviews?: { statistics?: { total?: number; average?: number } | null } | null };

/** Products in page order: the most popular first. */
export function pageProducts(data: unknown): Product[] {
  const found: Product[] = [];
  const walk = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!value || typeof value !== "object") return;
    const record = value as Record<string, unknown>;
    if (typeof record.slug === "string" && "reviews" in record && "name" in record) found.push(record as Product);
    else Object.values(record).forEach(walk);
  };
  walk(data);
  return found;
}

async function main() {
  const queue = ROOTS.map(slug => `/category/${slug}`);
  const seen = new Set(queue);
  const products = new Map<string, { reviews: number; rating: number; rank: number }>();
  let pages = 0, failures = 0;
  while (queue.length && pages < MAX_PAGES) {
    const path = queue.shift()!;
    await new Promise(resolve => setTimeout(resolve, DELAY_MS));
    const res = await fetch(ORIGIN + path, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (res?.status === 403 || res?.status === 429) throw new Error(`FairPrice asked us to stop (HTTP ${res.status})`);
    if (!res?.ok) { failures++; continue; }
    const $ = load(await res.text());
    const data = JSON.parse($("#__NEXT_DATA__").text() || "null");
    pages++;
    const ranks = new Set<string>();
    for (const { slug, reviews } of pageProducts(data)) {
      const sku = skuOf(slug);
      if (!sku || ranks.has(sku)) continue;
      ranks.add(sku);
      const previous = products.get(sku);
      products.set(sku, {
        reviews: Math.max(previous?.reviews ?? 0, reviews?.statistics?.total ?? 0),
        rating: Math.round((reviews?.statistics?.average ?? previous?.rating ?? 0) * 10) / 10,
        rank: Math.min(previous?.rank ?? Infinity, ranks.size),
      });
    }
    $('a[href^="/category/"]').each((_, link) => {
      const href = $(link).attr("href")!.split(/[?#]/)[0];
      if (!seen.has(href)) { seen.add(href); queue.push(href); }
    });
    if (pages % 25 === 0) console.error(`${pages} pages, ${products.size} products, ${queue.length} queued`);
  }
  const current = Object.keys(JSON.parse(readFileSync(FILE, "utf8")).fairprice).length;
  // A layout change should not wipe out a good ranking.
  if (products.size < Math.max(500, current / 2)) throw new Error(`Only ${products.size} products found; keeping the existing file`);
  const rows = [...products].sort(([a], [b]) => a.localeCompare(b)).map(([sku, p]) => `    "${sku}": [${p.reviews}, ${p.rating}, ${p.rank}]`);
  writeFileSync(FILE, `{\n  "updated": "${new Date().toISOString().slice(0, 10)}",\n  "fairprice": {\n${rows.join(",\n")}\n  }\n}\n`);
  console.log(`Saved ${products.size} products from ${pages} pages (${failures} failed, ${queue.length} unread).`);
}

if (process.argv[1]?.endsWith("popularity.ts")) main().catch(error => {
  console.error(error);
  process.exit(1);
});
