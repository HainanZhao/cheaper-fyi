import { describeSource } from "../sources";
import { confirmMenuLink, confirmMenuPicture, extractEachACup, pictureMenu, type MenuId } from "./bubbletea";
import { extractAmazon, type AmazonOffer } from "./amazon";
import { extractGainCity } from "./gaincity";
import { ExtractError, type FailureKind, type Extracted, extractBestDenki, extractFairPrice, fpSearchResults, extractJsonLd, extractShopify, shopifyJsonUrl, extractNikeProduct, nikeShipsInStock, type NikeOffer, extractDecathlonProduct, decathlonDeliveryRequest, decathlonShipsInStock, type DecathlonOffer } from "./extract";
import { extractWithRecipe, runRecipeRequest, type RecipeRequest } from "./recipe";
import { findRecipe, readerAllowsHost } from "./recipe-registry";

export type SourceConfig = {
  itemId: number;
  retailer: string;
  /** Pinned product page. Optional when `search` alone should find the product. */
  url?: string;
  /** Query for the shop's own search, used to find a stand-in when the pinned page fails. */
  search?: string;
  match: string[];
  /** Words that must NOT appear (e.g. "leg" for a whole chicken). */
  exclude?: string[];
  scale?: number;
  /** Price per this many kg, using the pack weight read from the product name. Replaces `scale`. */
  perWeightKg?: number;
  variant?: number;
  /** Name fragment of the one offer to read on a page with several (e.g. ticket tiers). */
  offerMatch?: string;
  /** Database reader: "key" for the newest enabled version, or "key@version" to pin one. */
  reader?: string;
  /** Require an explicit, in-stock SGD price for one product offer. */
  strictOffer?: { sku?: string };
  amazonOffer?: AmazonOffer;
  gainCitySku?: string;
  bestDenkiSku?: string;
  nikeOffer?: NikeOffer;
  /** Cup size to read from an Each-a-Cup product page, e.g. "medium". */
  eachACupSize?: string;
  /** Drink and price read by hand from a menu in data/picture-menus.json. */
  pictureMenu?: { menu: MenuId; drink: string; price: number };
  decathlonOffer?: DecathlonOffer;
  note?: string;
};

export type PrevObs = { price: number; excludeFromDrops: boolean } | null;

export type CheckResult =
  | { ok: true; itemId: number; retailer: string; url: string; replacedFrom?: string; price: number; regularPrice?: number; extracted: Extracted; excludeFromDrops: boolean; excludeReason?: string; note?: string }
  | { ok: false; itemId: number; retailer: string; url: string; error: string; kind: FailureKind };

const UA = "Mozilla/5.0 (compatible; cheaper.fyi price checker; +https://cheaper.fyi)";
// Overnight moves bigger than this are held until the next check confirms them.
const MAX_UNCONFIRMED_CHANGE = 0.4;

const DELAY_MS = 1500;
const lastHit = new Map<string, number>();

async function readSource(url: string, accept: string, retailer: string, jsonBody?: object, reader?: string, req?: RecipeRequest): Promise<string> {
  // One request per shop every 1.5s, whoever is calling.
  const target = req?.url ?? url;
  const host = new URL(target).hostname;
  const wait = (lastHit.get(host) ?? 0) + DELAY_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastHit.set(host, Date.now());
  const headers: Record<string, string> = {
    "User-Agent": UA,
    Accept: accept,
    "Accept-Language": "en-SG,en;q=0.9",
    ...(req?.headers ?? {}),
  };
  let body: string | undefined;
  if (jsonBody) body = JSON.stringify(jsonBody);
  else if (typeof req?.body === "string") body = req.body;
  else if (req?.body) {
    body = JSON.stringify(req.body);
    headers["Content-Type"] ??= "application/json";
  }
  if (body) headers["Content-Type"] ??= "application/json";
  const method = req?.method ?? (body ? "POST" : "GET");
  const res = await fetch(target, {
    method,
    headers,
    body,
    redirect: "follow",
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  if (res.status === 403 || res.status === 429) throw new ExtractError(`Shop blocked the request (HTTP ${res.status})`, "blocked");
  if (res.status === 404 || res.status === 410) throw new ExtractError(`Page is gone (HTTP ${res.status})`, "not_found");
  if (!res.ok) throw new ExtractError(`HTTP ${res.status}`, "http_error");
  const official = describeSource(retailer, res.url)?.official || readerAllowsHost(reader, new URL(res.url).hostname);
  if (!official) throw new ExtractError(`Redirected off the shop's site to ${new URL(res.url).hostname}`, "redirected");
  return res.text();
}

// A whole menu shares one picture, so confirm it once per scan rather than per drink.
const menuChecks = new Map<MenuId, { at: number; done: Promise<void> }>();
const MENU_CHECK_MS = 10 * 60_000;

function confirmMenu(id: MenuId, retailer: string): Promise<void> {
  const recent = menuChecks.get(id);
  if (recent && Date.now() - recent.at < MENU_CHECK_MS) return recent.done;
  const done = (async () => {
    const menu = pictureMenu(id);
    confirmMenuLink(await readSource(menu.page, "text/html", retailer), menu);
    const res = await fetch(menu.image, { headers: { "User-Agent": UA, Accept: "image/*" }, signal: AbortSignal.timeout(30_000), cache: "no-store" });
    if (!res.ok) throw new ExtractError(`Menu picture returned HTTP ${res.status}`, res.status === 404 ? "layout_changed" : "http_error");
    confirmMenuPicture(new Uint8Array(await res.arrayBuffer()), menu);
  })();
  menuChecks.set(id, { at: Date.now(), done });
  return done;
}

async function extract(src: SourceConfig & { url: string }): Promise<Extracted> {
  const host = new URL(src.url).hostname;
  if (src.reader) {
    const found = findRecipe(src.reader);
    if (!found) throw new ExtractError(`Reader "${src.reader}" is not enabled`, "extract_failed");
    // Same transport rules as readSource, but each chain step gets its own request.
    const fetchStep = async (target: string, init: { method: string; headers: Record<string, string>; body?: string }) => {
      const targetHost = new URL(target).hostname;
      const wait = (lastHit.get(targetHost) ?? 0) + DELAY_MS - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      lastHit.set(targetHost, Date.now());
      const res = await fetch(target, { method: init.method, headers: init.headers, body: init.body, redirect: "follow", signal: AbortSignal.timeout(15_000), cache: "no-store" });
      if (res.status === 403 || res.status === 429) throw new ExtractError(`Shop blocked the request (HTTP ${res.status})`, "blocked");
      if (res.status === 404 || res.status === 410) throw new ExtractError(`Page is gone (HTTP ${res.status})`, "not_found");
      if (!res.ok) throw new ExtractError(`HTTP ${res.status}`, "http_error");
      const official = describeSource(src.retailer, res.url)?.official || readerAllowsHost(src.reader, new URL(res.url).hostname);
      if (!official) throw new ExtractError(`Redirected off the shop's site to ${new URL(res.url).hostname}`, "redirected");
      return { text: await res.text(), url: res.url };
    };
    const page = await runRecipeRequest(found.recipe, src.url, UA, fetchStep);
    return extractWithRecipe(found.recipe, page.text, page.url);
  }
  if (src.eachACupSize) return extractEachACup(await readSource(src.url, "text/html", src.retailer), src.eachACupSize);
  if (src.pictureMenu) {
    const { menu, drink, price } = src.pictureMenu;
    await confirmMenu(menu, src.retailer);
    return { name: drink, price, currency: "SGD", available: true, method: "menu" };
  }
  if (src.amazonOffer) return extractAmazon(await readSource(src.url, "text/html", src.retailer), src.amazonOffer);
  if (src.gainCitySku) return extractGainCity(await readSource(src.url, "text/html", src.retailer), src.gainCitySku);
  if (src.bestDenkiSku) return extractBestDenki(await readSource(src.url, "text/html", src.retailer), src.bestDenkiSku);
  if (src.nikeOffer) {
    const { gtin, ...price } = extractNikeProduct(await readSource(src.url, "text/html", src.retailer), src.nikeOffer);
    // Nike's public inventory endpoint expects literal parentheses in its filter syntax.
    const styleColor = encodeURIComponent(src.nikeOffer.styleColor);
    const inventoryUrl = `https://api.nike.com/deliver/available_gtins/v3?filter=styleColor(${styleColor})&filter=merchGroup(XA)`;
    const inventory = await readSource(inventoryUrl, "application/json", src.retailer);
    return { ...price, available: nikeShipsInStock(inventory, src.nikeOffer.styleColor, gtin) };
  }
  if (src.decathlonOffer) {
    const { priceId, ...price } = extractDecathlonProduct(await readSource(src.url, "text/html", src.retailer), src.decathlonOffer);
    const inventory = await readSource("https://www.decathlon.sg/api/fulfiller/itemAvailability", "application/json", src.retailer,
      decathlonDeliveryRequest(src.decathlonOffer));
    return { ...price, available: decathlonShipsInStock(inventory, src.decathlonOffer, priceId) };
  }
  if (host.endsWith("fairprice.com.sg")) return extractFairPrice(await readSource(src.url, "text/html", src.retailer), src.url);
  if (src.url.includes("/products/")) {
    // Try Shopify's product JSON first; fall back to the page's JSON-LD.
    try {
      return extractShopify(await readSource(shopifyJsonUrl(src.url), "application/json", src.retailer), src.variant);
    } catch (e) {
      if (e instanceof ExtractError && e.kind === "needs_variant") throw e;
    }
  }
  return extractJsonLd(await readSource(src.url, "text/html", src.retailer), src.offerMatch, src.strictOffer);
}

/** Pack weight in kg from names like "1.4kg", "1200 G" or "300g". */
export function packWeightKg(name: string): number | null {
  const m = name.match(/(\d+(?:\.\d+)?)\s*(kg|g)\b/i);
  if (!m) return null;
  const v = parseFloat(m[1]);
  return m[2].toLowerCase() === "kg" ? v : v / 1000;
}

export const normaliseName = (s: string) =>
  s
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/(\d)\s+(kg|g|ml|l)\b/g, "$1$2")
    // Multi-packs: "12 x 1L" and "12x1l" are the same pack.
    .replace(/(\d)\s*x\s*(?=\d)/g, "$1x");

const normalise = normaliseName;

export async function checkSource(src: SourceConfig & { url: string }, prev: PrevObs): Promise<CheckResult> {
  const base = { itemId: src.itemId, retailer: src.retailer, url: src.url };
  try {
    const official = describeSource(src.retailer, src.url)?.official || readerAllowsHost(src.reader, new URL(src.url).hostname);
    if (!official) throw new ExtractError(`Not ${src.retailer}'s own website`, "not_official");
    const x = await extract(src);
    if (x.currency && x.currency.toUpperCase() !== "SGD") throw new ExtractError(`Price is in ${x.currency}, not SGD`, "wrong_currency");
    if (!x.available) throw new ExtractError("Out of stock — no price recorded", "out_of_stock");
    const name = normalise(x.name);
    const missing = src.match.filter((w) => !name.includes(normalise(w)));
    if (missing.length) throw new ExtractError(`Page product "${x.name}" doesn't match (missing: ${missing.join(", ")})`, "name_mismatch");
    const banned = (src.exclude ?? []).filter((w) => name.includes(normalise(w)));
    if (banned.length) throw new ExtractError(`Page product "${x.name}" is the wrong kind (has: ${banned.join(", ")})`, "name_mismatch");

    let factor = src.scale ?? 1;
    if (src.perWeightKg) {
      const kg = packWeightKg(x.name);
      if (!kg) throw new ExtractError(`Can't read the pack weight from "${x.name}"`, "name_mismatch");
      factor = src.perWeightKg / kg;
    }
    const scaled = (v: number) => Math.round(v * factor * 100) / 100;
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
    if (e instanceof ExtractError) return { ok: false, ...base, error: e.message, kind: e.kind };
    return { ok: false, ...base, error: e instanceof Error ? e.message : String(e), kind: "network" };
  }
}

const matches = (name: string, src: SourceConfig) => {
  const n = normalise(name);
  return src.match.every((w) => n.includes(normalise(w))) && !(src.exclude ?? []).some((w) => n.includes(normalise(w)));
};

export async function searchFairPrice(search: string) {
  const url = `https://www.fairprice.com.sg/search?query=${encodeURIComponent(search)}`;
  return fpSearchResults(await readSource(url, "text/html", "FairPrice"));
}

/**
 * Finds a stand-in on the shop's own search when the pinned page fails: an in-stock
 * product whose name has every `match` word. Prefers yesterday's stand-in so the
 * price series stays on one product, otherwise the cheapest.
 */
export async function findReplacement(src: SourceConfig, preferUrl: string | null, prevFor: (url: string) => PrevObs): Promise<CheckResult | null> {
  if (!src.search || !/fairprice/i.test(src.retailer)) return null;
  // Compare per kg when pack sizes differ, so a small pack doesn't look cheapest.
  const unitPrice = (x: Extracted) => (src.perWeightKg ? x.price / (packWeightKg(x.name) ?? Infinity) : x.price);
  let candidates: ReturnType<typeof fpSearchResults>;
  try {
    candidates = await searchFairPrice(src.search);
  } catch {
    return null;
  }
  const ok = candidates
    .filter((c) => c.url !== src.url && c.extracted.available && matches(c.extracted.name, src))
    .sort((a, b) => (a.url === preferUrl ? -1 : b.url === preferUrl ? 1 : unitPrice(a.extracted) - unitPrice(b.extracted)));
  for (const c of ok.slice(0, 3)) {
    // Re-read the product page itself so the stand-in passes the same checks as a pinned page.
    const r = await checkSource({ ...src, url: c.url, scale: src.scale }, prevFor(c.url));
    if (r.ok) return { ...r, replacedFrom: src.url ?? `search: ${src.search}` };
  }
  return null;
}
