/**
 * Harvests shops beyond FairPrice:
 *  - Sheng Siong: official sitemap + product JSON-LD. Adds tracked products and
 *    db_sources entries; the daily scan then keeps their prices fresh.
 *  - Lazada: current catalogue discounts from the public search endpoint. Each
 *    becomes a shop-claim deal (its "original price" is the seller's claim).
 *
 * Run by the daily scan workflow:
 *   npm run harvest:shops -- [--dry] [--shengsiong=500] [--lazada=0]
 */
import lazadaConfig from "../data/lazada.json";
import { hasDb, query } from "../lib/db";
import { ensureScanSchema } from "../lib/migrate";
import { extractJsonLd } from "../lib/pricing/extract";
import { productImageUrl } from "../lib/pricing/images";
import { normaliseName } from "../lib/pricing/check";
import { discountPct, fetchLazadaDeals, type LazadaDeal } from "../lib/pricing/lazada";
import type { Group } from "../lib/data";

const args = process.argv.slice(2);
const dry = args.includes("--dry");
const numArg = (name: string, fallback: number) => {
  const raw = args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const n = raw === undefined ? fallback : Number(raw);
  return Number.isSafeInteger(n) && n >= 0 ? n : fallback;
};
const SHENG_LIMIT = numArg("shengsiong", 500);
const LAZADA_PER_QUERY_CAP = numArg("lazada", 0);

const UA = "Mozilla/5.0 (compatible; cheaper.fyi price checker; +https://cheaper.fyi)";
const SS_HOST = "shengsiong.com.sg";
const SS_SITEMAP = `https://${SS_HOST}/sitemap.xml`;
const SS_KEYWORDS = [
  "rice", "milk", "egg", "bread", "oil", "sugar", "flour", "noodle", "pasta", "tissue", "toilet",
  "detergent", "shampoo", "soap", "toothpaste", "chicken", "fish", "pork", "vegetable", "fruit",
  "coffee", "tea", "water", "cheese", "butter", "yogurt", "cereal", "biscuit", "snack", "tuna",
  "sauce", "salt", "washing", "dishwash", "diaper", "wipes",
];
const STOP = new Set(["fresh", "pure", "original", "new", "value", "pack", "family", "premium", "singapore", "quality", "frozen", "chilled", "bundle", "with", "and", "the"]);

type SSProduct = { url: string; name: string; price: number; imageUrl: string };

function sizeOf(name: string): string {
  const multi = name.match(/(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*(kg|g|ml|l|cl)\b/i);
  if (multi) return `${multi[1]} x ${multi[2]}${multi[3].toLowerCase()}`;
  const one = name.match(/(\d+(?:\.\d+)?)\s*(kg|g|ml|l|cl)\b/i);
  return one ? `${one[1]}${one[2].toLowerCase()}` : "each";
}

function ssCategory(name: string): { category: string; group: Group } {
  const text = name.toLowerCase();
  if (/\b(beer|wine|liquor|spirits|whisky|vodka)\b/.test(text)) return { category: "Beer", group: "optional" };
  if (/\b(cat|dog)\b|litter|pet/.test(text)) return { category: "Pet supplies", group: "optional" };
  if (/diaper|baby|infant|toddler|kid/.test(text)) return { category: "Miscellaneous Goods & Services", group: "optional" };
  if (/shampoo|conditioner|toothpaste|toothbrush|soap|body wash|razor|skincare|lotion|vitamin|supplement/.test(text)) return { category: "Health", group: "core" };
  if (/detergent|tissue|toilet paper|kitchen towel|wipe|cleaner|dishwash|washing|bleach|trash bag|paper towel/.test(text)) return { category: "Household Durables & Services", group: "core" };
  if (/snack|sweet|chocolate|biscuit|cookie|ice cream|confection/.test(text)) return { category: "Food", group: "optional" };
  return { category: "Food", group: "core" };
}

/** Words that must appear on the product page for the scan to trust it. */
function matchWords(name: string): string[] {
  const words = normaliseName(name).split(/\s+/).filter((w) =>
    w.length >= 3 && !STOP.has(w) && !/^\d+(?:\.\d+)?(?:kg|g|ml|l|cl)$/.test(w) && !/^\d+$/.test(w));
  const uniq = [...new Set(words)];
  return uniq.sort((a, b) => b.length - a.length).slice(0, 2);
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml,application/xml,*/*" }, signal: AbortSignal.timeout(25_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res.text();
}

async function shengsiongCandidates(limit: number): Promise<string[]> {
  const xml = await fetchText(SS_SITEMAP);
  const urls = [...xml.matchAll(/<loc>(https:\/\/shengsiong\.com\.sg\/product\/[^<]+)<\/loc>/g)].map((m) => m[1]);
  console.log(`Sheng Siong sitemap: ${urls.length} product URLs (${xml.length} bytes: ${xml.slice(0, 120).replace(/\s+/g, " ")})`);
  const picked: string[] = [];
  const chosen = new Set<string>();
  // Round-robin over keywords so the import spans the supermarket, not one aisle.
  for (let round = 0; picked.length < limit; round++) {
    let added = false;
    for (const word of SS_KEYWORDS) {
      const match = urls.find((u) => !chosen.has(u) && u.toLowerCase().split("/").pop()!.includes(word));
      if (!match) continue;
      chosen.add(match);
      picked.push(match);
      added = true;
      if (picked.length >= limit) break;
    }
    if (!added) break;
    if (round > 200) break;
  }
  return picked;
}

async function readShengsiong(url: string): Promise<SSProduct | null> {
  const html = await fetchText(url);
  const pageUrl = new URL(url);
  // A few redirects land on another host (e.g. /product/... -> www). Require the official one.
  const product = extractJsonLd(html);
  if (!product.available || product.currency.toUpperCase() !== "SGD" || !(product.price > 0)) return null;
  const image = product.imageUrl ? productImageUrl(url, product.imageUrl) : null;
  if (!image) return null;
  if (pageUrl.hostname !== SS_HOST) return null;
  return { url, name: product.name, price: product.price, imageUrl: image };
}

async function firstShengsiong(known: Set<string>, limit: number) {
  const urls = (await shengsiongCandidates(limit * 2)).filter((u) => !known.has(u));
  const saved: { id: number; name: string; url: string; price: number }[] = [];
  let next = 0;
  let started = 0;
  async function worker() {
    while (next < urls.length && started < limit) {
      const url = urls[next++];
      started++;
      if (known.has(url)) continue;
      known.add(url);
      try {
        const product = await readShengsiong(url);
        if (!product) continue;
        if (dry) {
          saved.push({ id: 0, name: product.name, url, price: product.price });
          continue;
        }
        const { category, group } = ssCategory(product.name);
        const match = matchWords(product.name);
        if (!match.length) continue;
        const [item] = await query<{ id: number }>(
          `INSERT INTO items (id, name, category, unit, grp, switchable)
           VALUES (nextval('discovered_item_id_seq'), $1, $2, $3, $4, 'switchable') RETURNING id`,
          [product.name, category, sizeOf(product.name), group],
        );
        await query(
          `INSERT INTO db_sources (item_id, retailer, url, match, note) VALUES ($1, 'Sheng Siong', $2, $3, $4)
           ON CONFLICT (item_id, url) DO NOTHING`,
          [item.id, url, match, "Sheng Siong product page (harvested from the official sitemap)"],
        );
        await query(
          `INSERT INTO observations (item_id, observed_at, price_sgd, retailer, source_url, method, image_source_url)
           VALUES ($1, $2, $3, 'Sheng Siong', $4, $5, $6)
           ON CONFLICT (item_id, observed_at, price_sgd) DO NOTHING`,
          [item.id, new Date().toISOString(), product.price, url, "json-ld", product.imageUrl],
        );
        saved.push({ id: item.id, name: product.name, url, price: product.price });
      } catch (error) {
        if (started <= 3) console.error(`Sheng Siong ${url}: ${error instanceof Error ? error.message : String(error)}`);
        // One bad page must not stop the rest; the daily review will see failures.
      }
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));
  return saved;
}

type LazadaRow = LazadaDeal & { category: string; group: Group };

async function collectLazada(cap: number): Promise<LazadaRow[]> {
  const rows: LazadaRow[] = [];
  const seen = new Set<string>();
  for (const feed of lazadaConfig as { query: string; category: string; group: Group; take?: number }[]) {
    try {
      const deals = (await fetchLazadaDeals(feed.query)).sort((a, b) => discountPct(b) - discountPct(a));
      let taken = 0;
      const edge = cap > 0 ? cap : feed.take ?? 4;
      for (const deal of deals) {
        if (taken >= edge) break;
        if (seen.has(deal.itemId)) continue;
        const image = deal.imageUrl ? productImageUrl("https://www.lazada.sg/", deal.imageUrl) : null;
        if (!image) continue;
        seen.add(deal.itemId);
        taken++;
        rows.push({ ...deal, imageUrl: image, category: feed.category, group: feed.group });
      }
    } catch (error) {
      console.error(`Lazada ${feed.query}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return rows;
}

async function saveLazada(rows: LazadaRow[], existing: Map<string, number>, latest: Map<string, { price: number; regular: number | null; at: number }>) {
  let added = 0;
  for (const row of rows) {
    let itemId = existing.get(row.url);
    const prev = latest.get(row.url);
    if (prev && Math.abs(prev.price - row.price) < 0.01 && Math.abs((prev.regular ?? 0) - row.originalPrice) < 0.01 &&
        Date.now() - prev.at < 12 * 3600_000) continue;
    if (dry) {
      if (itemId) continue;
      added++;
      continue;
    }
    if (!itemId) {
      const [item] = await query<{ id: number }>(
        `INSERT INTO items (id, name, category, unit, grp, switchable)
         VALUES (nextval('discovered_item_id_seq'), $1, $2, $3, $4, 'switchable') RETURNING id`,
        [row.name, row.category, sizeOf(row.name), row.group],
      );
      itemId = item.id;
      existing.set(row.url, itemId);
    }
    await query(
      `INSERT INTO observations (item_id, observed_at, price_sgd, retailer, source_url, method, note, regular_price_sgd, image_source_url)
       VALUES ($1, $2, $3, 'Lazada', $4, 'lazada', $5, $6, $7)
       ON CONFLICT (item_id, observed_at, price_sgd) DO NOTHING`,
      [itemId, new Date().toISOString(), row.price, row.url, row.seller ? `Seller: ${row.seller}` : null, row.originalPrice, row.imageUrl],
    );
    added++;
  }
  return added;
}

async function main() {
  if (!dry && !hasDb()) throw new Error("DATABASE_URL is not set — use --dry to test");
  if (!dry) await ensureScanSchema();
  const known = new Set<string>();
  if (!dry) {
    const rows = await query<{ url: string | null }>(
      "SELECT url FROM db_sources",
    );
    for (const row of rows) if (row.url) known.add(row.url);
  }
  const existing = new Map<string, number>();
  const latest = new Map<string, { price: number; regular: number | null; at: number }>();
  if (!dry) {
    const rows = await query<{ source_url: string; item_id: number }>(
      "SELECT DISTINCT ON (source_url) source_url, item_id FROM observations WHERE source_url IS NOT NULL ORDER BY source_url, observed_at DESC",
    );
    for (const row of rows) existing.set(row.source_url, row.item_id);
    const deals = await query<{ source_url: string; price_sgd: string; regular_price_sgd: string | null; observed_at: Date }>(
      "SELECT DISTINCT ON (source_url) source_url, price_sgd, regular_price_sgd, observed_at FROM observations WHERE method = 'lazada' ORDER BY source_url, observed_at DESC",
    );
    for (const deal of deals) latest.set(deal.source_url, {
      price: Number(deal.price_sgd),
      regular: deal.regular_price_sgd === null ? null : Number(deal.regular_price_sgd),
      at: new Date(deal.observed_at).getTime(),
    });
  }

  const ss = await firstShengsiong(known, SHENG_LIMIT);
  console.log(`Sheng Siong: ${ss.length} products ${dry ? "found (dry)" : "added"}`);
  for (const p of ss.slice(0, 10)) console.log(`  ${dry ? "(candidate)" : `#${p.id}`} S$${p.price.toFixed(2)} ${p.name} — ${p.url}`);

  const lz = await collectLazada(LAZADA_PER_QUERY_CAP);
  const lzSaved = await saveLazada(lz, existing, latest);
  console.log(`Lazada: ${lzSaved} discount rows ${dry ? "found (dry)" : "added"}`);
  for (const d of lz.slice(0, 10)) console.log(`  ${discountPct(d).toFixed(0)}% off S$${d.price.toFixed(2)} (was S$${d.originalPrice.toFixed(2)}) ${d.name}`);

  if (!dry && (ss.length || lzSaved)) {
    const site = process.env.SITE_URL, secret = process.env.REVALIDATE_SECRET;
    if (site && secret) {
      const res = await fetch(new URL("/api/revalidate", site), { method: "POST", headers: { authorization: `Bearer ${secret}` } });
      console.log(res.ok ? "Site catalogue refreshed." : `Catalogue refresh failed: HTTP ${res.status}`);
      if (!res.ok) process.exitCode = 1;
    } else {
      console.log("SITE_URL / REVALIDATE_SECRET not set — catalogue will refresh on the next scan.");
    }
  }
}

main().catch((error) => { console.error(error); process.exit(1); });
