/**
 * Price extraction from official retailer pages. Each adapter reads the page's
 * machine-readable product data (never visible text), and separates the normal
 * shelf price from conditional promos (multi-buy, bundles).
 */

export type Extracted = {
  name: string;
  /** What one unit costs today with no conditions attached. */
  price: number;
  /** Normal shelf price, when the page gives it separately. */
  regularPrice?: number;
  currency: string;
  available: boolean;
  method: "fairprice" | "shopify" | "json-ld";
  /** Promo seen but not counted (multi-buy etc.), or counted (single-item discount). */
  promo?: string;
};

export type FailureKind =
  | "blocked" | "not_found" | "http_error" | "redirected" | "not_official" | "extract_failed"
  | "layout_changed" | "needs_variant" | "out_of_stock" | "name_mismatch" | "wrong_currency" | "network";

export class ExtractError extends Error {
  constructor(message: string, readonly kind: FailureKind = "extract_failed") {
    super(message);
  }
}

const num = (v: unknown) => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Slice of the first complete JSON object/array in text, ignoring braces inside strings. */
function firstJsonValue(text: string): string | null {
  const start = text.search(/[{[]/);
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{" || c === "[") depth++;
    else if ((c === "}" || c === "]") && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

function jsonLdBlocks(html: string): unknown[] {
  const out: unknown[] = [];
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    // FairPrice puts raw newlines inside strings and a stray "}" after the object.
    const text = m[1].replace(/[\u0000-\u001f]+/g, " ");
    const json = firstJsonValue(text);
    if (!json) continue;
    try { out.push(JSON.parse(json)); } catch { /* skip unparseable block */ }
  }
  return out;
}

function findProductLd(node: unknown): Record<string, unknown> | null {
  if (Array.isArray(node)) {
    for (const n of node) { const f = findProductLd(n); if (f) return f; }
  } else if (node && typeof node === "object") {
    const o = node as Record<string, unknown>;
    const t = o["@type"];
    if (t === "Product" || (Array.isArray(t) && t.includes("Product"))) return o;
    if (o["@graph"]) return findProductLd(o["@graph"]);
  }
  return null;
}

/** Every Product node in a JSON-LD block (a ticket page lists several). */
function findProducts(node: unknown, out: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (Array.isArray(node)) {
    for (const n of node) findProducts(n, out);
  } else if (node && typeof node === "object") {
    const o = node as Record<string, unknown>;
    const t = o["@type"];
    if (t === "Product" || (Array.isArray(t) && t.includes("Product"))) out.push(o);
    for (const v of Object.values(o)) findProducts(v, out);
  }
  return out;
}

export function extractJsonLd(html: string, offerMatch?: string): Extracted {
  const blocks = jsonLdBlocks(html);
  const products = blocks.flatMap((b) => findProducts(b));
  if (!products.length) throw new ExtractError("No product data on page");
  if (offerMatch) {
    // Pick one named offer (e.g. the adult non-peak ticket) off a page that
    // lists several, e.g. Resorts World Sentosa ticket pages.
    const want = offerMatch.toLowerCase();
    for (const product of products) {
      const offersRaw = product.offers;
      const offers = (Array.isArray(offersRaw) ? offersRaw : [offersRaw]).filter(Boolean) as Record<string, unknown>[];
      const offer = offers.find((o) => String(o.name ?? "").toLowerCase().includes(want));
      if (!offer) continue;
      const price = num(offer.price ?? offer.lowPrice);
      if (price === null) throw new ExtractError("Product data has no price");
      return {
        name: String(product.name ?? ""),
        price,
        currency: String(offer.priceCurrency ?? ""),
        available: !/OutOfStock|Discontinued|SoldOut/i.test(String(offer.availability ?? "")),
        method: "json-ld",
      };
    }
    throw new ExtractError(`No offer named "${offerMatch}" on page`, "needs_variant");
  }
  const product = products[0];
  const offersRaw = product.offers;
  const offers = (Array.isArray(offersRaw) ? offersRaw : [offersRaw]).filter(Boolean) as Record<string, unknown>[];
  const offer = offers[0];
  const price = num(offer?.price ?? offer?.lowPrice);
  if (!offer || price === null) throw new ExtractError("Product data has no price");
  if (offers.length > 1 || offer["@type"] === "AggregateOffer") throw new ExtractError("Page lists several prices — pin a single product", "needs_variant");
  return {
    name: String(product.name ?? ""),
    price,
    currency: String(offer.priceCurrency ?? ""),
    available: !/OutOfStock|Discontinued|SoldOut/i.test(String(offer.availability ?? "")),
    method: "json-ld",
  };
}

// --- FairPrice: Next.js page data has shelf price (mrp), discount and offer rules. ---

type FpOffer = { description?: string; price?: number; rule?: { buy?: Record<string, { q?: number }> } };

function findFpProduct(node: unknown, slug: string): Record<string, unknown> | null {
  let first: Record<string, unknown> | null = null;
  const walk = (n: unknown): Record<string, unknown> | null => {
    if (Array.isArray(n)) { for (const x of n) { const f = walk(x); if (f) return f; } return null; }
    if (!n || typeof n !== "object") return null;
    const o = n as Record<string, unknown>;
    if ("storeSpecificData" in o && "name" in o && "slug" in o) {
      if (o.slug === slug) return o;
      first ??= o;
    }
    for (const v of Object.values(o)) { const f = walk(v); if (f) return f; }
    return null;
  };
  return walk(node) ?? first;
}

function fpNextData(html: string): unknown | null {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  return m ? JSON.parse(m[1]) : null;
}

/** Reads one FairPrice product object (same shape on product and search pages). */
export function fpProductToExtracted(p: Record<string, unknown>): Extracted {
  const store = ((p.storeSpecificData as Record<string, unknown>[]) ?? [])[0] ?? {};
  const mrp = num(store.mrp);
  if (mrp === null) throw new ExtractError("No shelf price in page data", "layout_changed");
  const discount = num(store.discount) ?? 0;
  const unit = String((p.metaData as Record<string, unknown> | undefined)?.DisplayUnit ?? "");
  const offers = (p.offers as FpOffer[] | undefined) ?? [];

  // A discount only counts when some offer applies to buying a single unit.
  const single = offers.find((o) => {
    const qty = Object.values(o.rule?.buy ?? {}).reduce((s, b) => s + (b.q ?? 1), 0);
    return qty === 1;
  });
  const conditional = offers.find((o) => o !== single);
  // Offer "price" is sometimes an amount off, so use the store's own discount figure.
  const price = single && discount > 0 && discount < mrp ? mrp - discount : mrp;

  return {
    name: `${p.name} ${unit}`.trim(),
    price: Math.round(price * 100) / 100,
    regularPrice: mrp,
    currency: String((store.currency as Record<string, unknown> | undefined)?.name ?? "SGD"),
    available: Number(store.stock ?? 0) > 0 || Number(store.inStoreStock ?? 0) > 0,
    method: "fairprice",
    promo: single ? single.description : conditional ? `Not counted: ${conditional.description}` : undefined,
  };
}

export function extractFairPrice(html: string, url: string): Extracted {
  const data = fpNextData(html);
  if (!data) return extractJsonLd(html);
  const slug = new URL(url).pathname.split("/").filter(Boolean).pop() ?? "";
  const p = findFpProduct(data, slug);
  if (!p) throw new ExtractError("Product not found in page data (page may have changed)", "layout_changed");
  const x = fpProductToExtracted(p);

  // Canary: the page's Google-facing price must agree with ours (or the shelf price).
  // A mismatch means FairPrice changed its page data and our reading may be wrong.
  try {
    const ld = extractJsonLd(html);
    const near = (a: number, b: number) => Math.abs(a - b) < 0.015;
    if (!near(ld.price, x.price) && !near(ld.price, x.regularPrice ?? x.price)) {
      throw new ExtractError(`Price fields disagree (page data ${x.price}, product markup ${ld.price}) — page layout may have changed`, "layout_changed");
    }
  } catch (e) {
    if (e instanceof ExtractError && e.kind === "layout_changed") throw e;
  }
  return x;
}

/** Every product on a FairPrice search page, with its page URL. */
export function fpSearchResults(html: string): { url: string; extracted: Extracted }[] {
  const data = fpNextData(html);
  if (!data) throw new ExtractError("Search page has no product data", "layout_changed");
  const out = new Map<string, { url: string; extracted: Extracted }>();
  const walk = (n: unknown) => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (!n || typeof n !== "object") return;
    const o = n as Record<string, unknown>;
    if ("storeSpecificData" in o && "name" in o && typeof o.slug === "string") {
      if (!out.has(o.slug)) {
        try { out.set(o.slug, { url: `https://www.fairprice.com.sg/product/${o.slug}`, extracted: fpProductToExtracted(o) }); } catch { /* skip unpriced */ }
      }
      return;
    }
    Object.values(o).forEach(walk);
  };
  walk(data);
  return [...out.values()];
}

// --- Shopify stores: /products/<handle>.js returns prices in cents per variant. ---

type ShopifyVariant = { id: number; title: string; price: number; compare_at_price: number | null; available: boolean };

export function shopifyJsonUrl(url: string) {
  const u = new URL(url);
  const handle = u.pathname.match(/\/products\/([^/?#]+)/)?.[1];
  if (!handle) throw new ExtractError("Not a Shopify product URL");
  return `${u.origin}/products/${handle}.js`;
}

export function extractShopify(json: string, variantId?: number): Extracted {
  const p = JSON.parse(json) as { title: string; variants: ShopifyVariant[] };
  let v: ShopifyVariant | undefined;
  if (variantId) v = p.variants.find((x) => x.id === variantId);
  else if (p.variants.length === 1) v = p.variants[0];
  if (!v) throw new ExtractError(variantId ? `Variant ${variantId} no longer on page` : `Page sells ${p.variants.length} models — set "variant" to one of: ${p.variants.map((x) => `${x.id} (${x.title})`).join(", ")}`, "needs_variant");
  return {
    name: `${p.title} ${v.title === "Default Title" ? "" : v.title}`.trim(),
    price: v.price / 100,
    regularPrice: v.compare_at_price ? v.compare_at_price / 100 : undefined,
    currency: "SGD",
    available: v.available,
    method: "shopify",
  };
}
