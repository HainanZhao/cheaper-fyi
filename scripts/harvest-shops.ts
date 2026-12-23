/**
 * Harvests shops beyond FairPrice:
 *  - Sheng Siong: official sitemap + product JSON-LD.
 *  - Lazada: current catalogue discounts from the public search endpoint. Its
 *    "original price" is the seller's claim, not a tracked price history.
 *
 * Two delivery modes:
 *  - Direct Postgres (`npm run harvest:shops`, the GitHub Actions job).
 *  - HTTP ingest (`--ingest=https://www.cheaper.fyi/api/harvest/ingest`) when the
 *    shop only answers requests from a particular network; the site stores the
 *    entries. Auth comes from SCAN_REVIEW_TOKEN.
 *
 *   npm run harvest:shops -- [--dry] [--shengsiong=500] [--lazada=0]
 */
import lazadaConfig from "../data/lazada.json";
import { hasDb, query } from "../lib/db";
import { ensureScanSchema } from "../lib/migrate";
import { extractJsonLd } from "../lib/pricing/extract";
import { productImageUrl } from "../lib/pricing/images";
import { dealScore, fetchLazadaDeals } from "../lib/pricing/lazada";
import type { Group } from "../lib/data";

const args = process.argv.slice(2);
const dry = args.includes("--dry");
const ingestArg = args.find((a) => a.startsWith("--ingest="))?.slice("--ingest=".length);
const ingestUrl = ingestArg || process.env.HARVEST_INGEST_URL || process.env.INGEST_URL || "";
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

type HarvestEntry = {
  kind: "shengsiong" | "lazada";
  url: string;
  name: string;
  price: number;
  regularPrice?: number;
  imageUrl: string;
  category: string;
  unit: string;
  group: Group;
  note?: string | null;
};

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

async function readShengsiong(url: string): Promise<HarvestEntry | null> {
  const html = await fetchText(url);
  if (new URL(url).hostname !== SS_HOST) return null;
  const product = extractJsonLd(html);
  if (!product.available || product.currency.toUpperCase() !== "SGD" || !(product.price > 0)) return null;
  const image = product.imageUrl ? productImageUrl(url, product.imageUrl) : null;
  if (!image) return null;
  const { category, group } = ssCategory(product.name);
  return { kind: "shengsiong", url, name: product.name, price: product.price, imageUrl: image, category, unit: sizeOf(product.name), group };
}

async function collectShengsiong(known: Set<string>, limit: number): Promise<HarvestEntry[]> {
  const urls = (await shengsiongCandidates(limit * 2)).filter((u) => !known.has(u));
  const out: HarvestEntry[] = [];
  let next = 0;
  let started = 0;
  let errors = 0;
  async function worker() {
    while (next < urls.length && started < limit) {
      const url = urls[next++];
      started++;
      if (known.has(url)) continue;
      known.add(url);
      try {
        const product = await readShengsiong(url);
        if (product) out.push(product);
      } catch (error) {
        if (errors++ < 3) console.error(`Sheng Siong ${url}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));
  return out.slice(0, limit);
}

async function collectLazada(cap: number): Promise<HarvestEntry[]> {
  const rows: HarvestEntry[] = [];
  const seen = new Set<string>();
  for (const feed of lazadaConfig as { query: string; category: string; group: Group; take?: number }[]) {
    try {
      const deals = (await fetchLazadaDeals(feed.query)).sort((a, b) => dealScore(b) - dealScore(a));
      let taken = 0;
      const edge = cap > 0 ? cap : feed.take ?? 4;
      for (const deal of deals) {
        if (taken >= edge) break;
        if (seen.has(deal.itemId)) continue;
        const image = deal.imageUrl ? productImageUrl("https://www.lazada.sg/", deal.imageUrl) : null;
        if (!image) continue;
        seen.add(deal.itemId);
        taken++;
        rows.push({
          kind: "lazada", url: deal.url, name: deal.name, price: deal.price, regularPrice: deal.originalPrice,
          imageUrl: image, category: feed.category, unit: sizeOf(deal.name), group: feed.group,
          note: deal.seller ? `Seller: ${deal.seller}` : null,
        });
      }
      // Space requests out; Lazada serves a captcha if the whole list is hit at once.
      await new Promise((resolve) => setTimeout(resolve, 2500));
    } catch (error) {
      console.error(`Lazada ${feed.query}: ${error instanceof Error ? error.message : String(error)}`);
      break; // Don't keep hitting a blocked endpoint.
    }
  }
  return rows;
}

async function postEntries(entries: HarvestEntry[]) {
  const token = process.env.SCAN_REVIEW_TOKEN;
  if (!token) throw new Error("SCAN_REVIEW_TOKEN is required for --ingest");
  let added = 0, updated = 0;
  for (let i = 0; i < entries.length; i += 50) {
    const res = await fetch(ingestUrl, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ entries: entries.slice(i, i + 50), finish: false }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new Error(`Ingest failed: HTTP ${res.status} ${await res.text()}`);
    const result = await res.json() as { added?: number; updated?: number };
    added += result.added ?? 0;
    updated += result.updated ?? 0;
  }
  const res = await fetch(ingestUrl, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ entries: [], finish: true }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`Catalogue refresh failed: HTTP ${res.status}`);
  return { added, updated };
}

async function saveDirect(entries: HarvestEntry[], known: Set<string>) {
  let added = 0;
  for (const entry of entries) {
    if (known.has(entry.url)) continue;
    known.add(entry.url);
    if (dry) { added++; continue; }
    const [item] = await query<{ id: number }>(
      `INSERT INTO items (id, name, category, unit, grp, switchable)
       VALUES (nextval('discovered_item_id_seq'), $1, $2, $3, $4, 'switchable') RETURNING id`,
      [entry.name, entry.category, entry.unit, entry.group],
    );
    await query(
      `INSERT INTO observations (item_id, observed_at, price_sgd, retailer, source_url, method, note, regular_price_sgd, image_source_url)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (item_id, observed_at, price_sgd) DO NOTHING`,
      [item.id, new Date().toISOString(), entry.price, entry.kind === "lazada" ? "Lazada" : "Sheng Siong", entry.url,
        entry.kind, entry.note ?? null, entry.regularPrice ?? null, entry.imageUrl],
    );
    added++;
  }
  return added;
}

async function main() {
  if (!dry && !ingestUrl && !hasDb()) throw new Error("DATABASE_URL is not set — use --dry to test");
  if (!dry && !ingestUrl) await ensureScanSchema();
  const known = new Set<string>();
  if (!dry && !ingestUrl) {
    const rows = await query<{ source_url: string }>("SELECT DISTINCT source_url FROM observations WHERE source_url IS NOT NULL");
    for (const row of rows) if (row.source_url) known.add(row.source_url);
  }

  const ss = SHENG_LIMIT === 0 ? [] : await collectShengsiong(known, SHENG_LIMIT);
  const lz = await collectLazada(LAZADA_PER_QUERY_CAP);
  console.log(`Sheng Siong: ${ss.length} products ${dry ? "found (dry)" : "collected"}`);
  for (const p of ss.slice(0, 6)) console.log(`  S$${p.price.toFixed(2)} ${p.name} — ${p.url}`);
  console.log(`Lazada: ${lz.length} discount rows ${dry ? "found (dry)" : "collected"}`);
  for (const d of lz.slice(0, 6)) console.log(`  ${(((d.regularPrice! - d.price) / d.regularPrice!) * 100).toFixed(0)}% off S$${d.price.toFixed(2)} (was S$${d.regularPrice!.toFixed(2)}) ${d.name}`);

  if (dry) return;
  const entries = [...ss, ...lz];
  let added: number;
  if (ingestUrl) {
    const result = await postEntries(entries);
    added = result.added;
    console.log(`Ingest: ${added} new items, ${result.updated} price updates.`);
  } else {
    added = await saveDirect(entries, known);
    console.log(`Saved ${added} new items.`);
    if (added) {
      const site = process.env.SITE_URL, secret = process.env.REVALIDATE_SECRET;
      if (site && secret) {
        const res = await fetch(new URL("/api/revalidate", site), { method: "POST", headers: { authorization: `Bearer ${secret}` } });
        console.log(res.ok ? "Site catalogue refreshed." : `Catalogue refresh failed: HTTP ${res.status}`);
        if (!res.ok) process.exitCode = 1;
      }
    }
  }
}

main().catch((error) => { console.error(error); process.exit(1); });
