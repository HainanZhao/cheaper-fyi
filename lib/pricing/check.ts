import { describeSource } from "../sources";
import { ExtractError, extractFairPrice, extractJsonLd, extractShopify, shopifyJsonUrl, type Extracted } from "./extract";

export type SourceConfig = {
  itemId: number;
  retailer: string;
  url: string;
  match: string[];
  scale?: number;
  variant?: number;
  note?: string;
};

export type PrevObs = { price: number; excludeFromDrops: boolean } | null;

export type CheckResult =
  | { ok: true; itemId: number; retailer: string; url: string; price: number; regularPrice?: number; extracted: Extracted; excludeFromDrops: boolean; excludeReason?: string; note?: string }
  | { ok: false; itemId: number; retailer: string; url: string; error: string };

const UA = "Mozilla/5.0 (compatible; cheaper.fyi price checker; +https://cheaper.fyi)";
// Overnight moves bigger than this are held until the next check confirms them.
const MAX_UNCONFIRMED_CHANGE = 0.4;

async function get(url: string, accept: string, retailer: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Accept: accept, "Accept-Language": "en-SG,en;q=0.9" },
    redirect: "follow",
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  if (res.status === 403 || res.status === 429) throw new ExtractError(`Shop blocked the request (HTTP ${res.status})`);
  if (!res.ok) throw new ExtractError(`HTTP ${res.status}`);
  if (!describeSource(retailer, res.url)?.official) throw new ExtractError(`Redirected off the shop's site to ${new URL(res.url).hostname}`);
  return res.text();
}

async function extract(src: SourceConfig): Promise<Extracted> {
  const host = new URL(src.url).hostname;
  if (host.endsWith("fairprice.com.sg")) return extractFairPrice(await get(src.url, "text/html", src.retailer), src.url);
  if (src.url.includes("/products/")) {
    // Try Shopify's product JSON first; fall back to the page's JSON-LD.
    try {
      return extractShopify(await get(shopifyJsonUrl(src.url), "application/json", src.retailer), src.variant);
    } catch (e) {
      if (e instanceof ExtractError && /variant|models/.test(e.message)) throw e;
    }
  }
  return extractJsonLd(await get(src.url, "text/html", src.retailer));
}

const normalise = (s: string) => s.toLowerCase().replace(/\s+/g, " ").replace(/(\d)\s+(kg|g|ml|l)\b/g, "$1$2");

export async function checkSource(src: SourceConfig, prev: PrevObs): Promise<CheckResult> {
  const base = { itemId: src.itemId, retailer: src.retailer, url: src.url };
  try {
    if (!describeSource(src.retailer, src.url)?.official) throw new ExtractError(`Not ${src.retailer}'s own website`);
    const x = await extract(src);
    if (x.currency && x.currency.toUpperCase() !== "SGD") throw new ExtractError(`Price is in ${x.currency}, not SGD`);
    if (!x.available) throw new ExtractError("Out of stock — no price recorded");
    const name = normalise(x.name);
    const missing = src.match.filter((w) => !name.includes(normalise(w)));
    if (missing.length) throw new ExtractError(`Page product "${x.name}" doesn't match (missing: ${missing.join(", ")})`);

    const scaled = (v: number) => Math.round(v * (src.scale ?? 1) * 100) / 100;
    const price = scaled(x.price);
    let excludeFromDrops = false;
    let excludeReason: string | undefined;
    if (prev) {
      const change = Math.abs(price - prev.price) / prev.price;
      const confirmsHeldPrice = prev.excludeFromDrops && Math.abs(price - prev.price) / prev.price < 0.01;
      if (change > MAX_UNCONFIRMED_CHANGE && !confirmsHeldPrice) {
        excludeFromDrops = true;
        excludeReason = `Changed ${Math.round(change * 100)}% since the last check — held until the next check confirms it.`;
      }
    }
    return { ok: true, ...base, price, regularPrice: x.regularPrice && scaled(x.regularPrice), extracted: x, excludeFromDrops, excludeReason, note: x.promo ?? src.note };
  } catch (e) {
    return { ok: false, ...base, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Checks sources one at a time with a pause per shop, to stay polite. */
export async function checkAll(sources: SourceConfig[], prevFor: (itemId: number, url: string) => PrevObs, delayMs = 1500) {
  const results: CheckResult[] = [];
  const lastHit = new Map<string, number>();
  for (const src of sources) {
    const host = new URL(src.url).hostname;
    const wait = (lastHit.get(host) ?? 0) + delayMs - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    results.push(await checkSource(src, prevFor(src.itemId, src.url)));
    lastHit.set(host, Date.now());
  }
  return results;
}
