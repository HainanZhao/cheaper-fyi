/**
 * Price extraction from official retailer pages, using structured product data
 * when available and separating public shelf prices from conditional offers.
 */

export type Extracted = {
  name: string;
  /** What one unit costs today with no conditions attached. */
  price: number;
  /** Normal shelf price, when the page gives it separately. */
  regularPrice?: number;
  currency: string;
  available: boolean;
  method: "fairprice" | "shopify" | "json-ld" | "amazon" | "nike" | "decathlon" | "gaincity" | "best-denki" | "each-a-cup" | "menu" | "recipe" | "feed";
  imageUrl?: string;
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

function strictPrice(value: unknown): number | null {
  return /^\d+(?:\.\d{1,2})?$/.test(String(value)) ? num(value) : null;
}

function productImage(image: unknown): string | undefined {
  if (typeof image === "string") return image.trim() || undefined;
  if (Array.isArray(image)) return image.map(productImage).find(Boolean);
  if (image && typeof image === "object") {
    const { contentUrl, contentURL, url } = image as Record<string, unknown>;
    return productImage(contentUrl ?? contentURL ?? url);
  }
}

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

export function extractJsonLd(html: string, offerMatch?: string, strict?: { sku?: string }): Extracted {
  const blocks = jsonLdBlocks(html);
  const products = blocks.flatMap((b) => findProducts(b)).filter(
    (p) => !strict?.sku || [p.sku, p.mpn].includes(strict.sku),
  );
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
        imageUrl: productImage(offer.image ?? product.image),
      };
    }
    throw new ExtractError(`No offer named "${offerMatch}" on page`, "needs_variant");
  }
  const product = products[0];
  const offersRaw = product.offers;
  const offers = (Array.isArray(offersRaw) ? offersRaw : [offersRaw]).filter(Boolean) as Record<string, unknown>[];
  const offer = offers[0];
  const rawPrice = offer?.price;
  const price = strict ? strictPrice(rawPrice) : num(rawPrice ?? offer?.lowPrice);
  if (!offer || price === null) throw new ExtractError("Product data has no price");
  if (offers.length > 1 || offer["@type"] === "AggregateOffer") throw new ExtractError("Page lists several prices — pin a single product", "needs_variant");
  if (strict) {
    if (products.filter((p) => p.name).length > 1) throw new ExtractError("Page lists several products — pin a SKU", "needs_variant");
    if (String(offer.priceCurrency).toUpperCase() !== "SGD") throw new ExtractError("Product price is not explicitly in SGD", "wrong_currency");
    if (!/(^|\/)InStock$/i.test(String(offer.availability))) throw new ExtractError("Product is not confirmed in stock", "out_of_stock");
    if (offer.eligibleQuantity || offer.eligibleCustomerType || offer.validForMemberTier)
      throw new ExtractError("Product price has purchase conditions");
  }
  return {
    name: String(product.name ?? ""),
    price,
    currency: String(offer.priceCurrency ?? ""),
    available: !/OutOfStock|Discontinued|SoldOut/i.test(String(offer.availability ?? "")),
    method: "json-ld",
    imageUrl: productImage(offer.image ?? product.image),
  };
}

/** Best Denki renders the exact SKU, public price and online cart availability in the product HTML. */
export function extractBestDenki(html: string, sku: string): Extracted {
  const attribute = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`, "i"))?.[1];
  const form = html.match(/<form\b[^>]*\bid="product_addtocart_form"[^>]*>[\s\S]*?<\/form>/i)?.[0];
  const formTag = form?.match(/^<form\b[^>]*>/i)?.[0] ?? "";
  const pageSku = html.match(/itemprop="sku"[^>]*>\s*([^<\s]+)\s*</i)?.[1];
  if (pageSku !== sku) throw new ExtractError("Best Denki product SKU changed or is missing", "name_mismatch");

  const stock = /<div\s+class="stock available"\s+title="Availability"\s*>\s*Availability:\s*<span[^>]*>\s*In stock\s*<\/span>/i.test(html);
  const button = form?.match(/<button\b[^>]*\bid="product-addtocart-button"[^>]*>/i)?.[0] ?? "";
  if (!stock || !button || /\bdisabled\b/i.test(button)) throw new ExtractError("Best Denki online stock is unavailable", "out_of_stock");
  const productId = attribute(formTag, "action")?.match(/\/product\/(\d+)\/$/)?.[1];
  if (attribute(formTag, "data-product-sku") !== sku || !productId) {
    throw new ExtractError("Best Denki cart SKU could not be verified", "name_mismatch");
  }

  const tags = Array.from(html.matchAll(/<meta\b[^>]*>/gi), ([tag]) => tag);
  const meta = (property: string) => {
    const tag = tags.find((tag) => attribute(tag, "property") === property);
    return tag && attribute(tag, "content");
  };
  const priceTag = html.match(new RegExp(`<span\\b[^>]*\\bid="product-price-${productId}"[^>]*>`, "i"))?.[0] ?? "";
  const price = strictPrice(meta("product:price:amount"));
  if (meta("product:price:currency") !== "SGD") throw new ExtractError("Best Denki price is not explicitly in SGD", "wrong_currency");
  if (price === null || attribute(priceTag, "data-price-type") !== "finalPrice" ||
      price !== strictPrice(attribute(priceTag, "data-price-amount"))) {
    throw new ExtractError("Best Denki price fields disagree", "layout_changed");
  }
  const name = meta("og:title")?.replace(/&#x20;|&#32;/gi, " ").replace(/&amp;/g, "&").trim();
  if (!name || meta("og:type") !== "product") throw new ExtractError("Best Denki product title is missing", "layout_changed");
  return { name, price, currency: "SGD", available: true, method: "best-denki", imageUrl: meta("og:image") };
}

export type NikeOffer = { styleColor: string; size: string };

type NikePage = {
  props?: { pageProps?: {
    marketPlace?: string;
    locale?: { merchGroup?: string };
    selectedProduct?: {
      styleColor?: string;
      statusModifier?: string;
      isMemberProduct?: boolean;
      isRestrictedAccess?: boolean;
      colorDescription?: string;
      productInfo?: { fullTitle?: string };
      prices?: { currentPrice?: number; currency?: string };
      sizes?: { label?: string; localizedLabelPrefix?: string; status?: string; gtins?: { gtin?: string }[] }[];
    };
  } };
};

export function extractNikeProduct(html: string, expected: NikeOffer): Omit<Extracted, "available"> & { gtin: string } {
  const page = (nextPageData(html) as NikePage | null)?.props?.pageProps;
  const selected = page?.selectedProduct;
  if (page?.marketPlace !== "SG" || page.locale?.merchGroup !== "XA" || selected?.styleColor !== expected.styleColor) {
    throw new ExtractError("Nike marketplace or style changed", "name_mismatch");
  }
  if (selected.statusModifier !== "BUYABLE_BUY") throw new ExtractError("Nike style is not currently buyable", "out_of_stock");
  if (selected.isMemberProduct !== false || selected.isRestrictedAccess !== false) {
    throw new ExtractError("Nike price may require membership or restricted access");
  }
  const sizes = selected.sizes?.filter((size) => size.label === expected.size && size.localizedLabelPrefix === "US") ?? [];
  const variants = jsonLdBlocks(html).flatMap((block) => findProducts(block)).filter(
    (variant) => variant.mpn === expected.styleColor && String(variant.size) === expected.size,
  );
  const [variant] = variants;
  const gtin = variant?.gtin;
  if (sizes.length !== 1 || sizes[0].status !== "ACTIVE" || variants.length !== 1 ||
    typeof gtin !== "string" || !/^\d{8,14}$/.test(gtin) || !sizes[0].gtins?.some((entry) => entry.gtin === gtin)) {
    throw new ExtractError("Nike size or its GTIN could not be confirmed", "needs_variant");
  }
  const offer = variant.offers as Record<string, unknown> | undefined;
  const price = strictPrice(offer?.price);
  if (offer?.priceCurrency !== "SGD" || selected.prices?.currency !== "SGD") {
    throw new ExtractError("Nike price is not explicitly in SGD", "wrong_currency");
  }
  if (price === null || price !== selected.prices?.currentPrice ||
    offer.eligibleQuantity || offer.eligibleCustomerType || offer.validForMemberTier) {
    throw new ExtractError("Nike price disagrees with the selected style or has conditions", "layout_changed");
  }
  if (!selected.productInfo?.fullTitle || !selected.colorDescription) {
    throw new ExtractError("Nike product title or color is missing", "layout_changed");
  }
  return {
    name: `${selected.productInfo.fullTitle} - ${selected.colorDescription} - US ${expected.size}`,
    price, currency: "SGD", method: "nike", gtin,
    imageUrl: productImage(variant.image),
  };
}

export function nikeShipsInStock(json: string, styleColor: string, gtin: string): boolean {
  const data = JSON.parse(json) as { objects?: {
    styleColor?: string; gtin?: string; method?: string; level?: string; available?: boolean;
    locationId?: { id?: string; type?: string };
  }[] };
  if (!Array.isArray(data.objects)) throw new ExtractError("Nike stock response has no inventory", "layout_changed");
  const stock = data.objects.filter((row) => row.styleColor === styleColor && row.gtin === gtin &&
    row.method === "SHIP" && row.locationId?.id === "XA" && row.locationId?.type === "merchGroup");
  return stock.length === 1 && stock[0].available === true && stock[0].level !== "OOS";
}

export type DecathlonOffer = { modelId: string; skuId: string; optionId: string };

const DECATHLON_FULFILLER = "dkt-fulfiller-sg";
const DECATHLON_DELIVERY = "USER_DELIVERY";

type DecathlonPage = {
  props?: { pageProps?: { product?: {
    modelId?: string;
    partnerCountry?: string;
    partnerName?: string;
    price?: { currency?: string; value?: number };
    items?: {
      modelId?: string; skuId?: string; optionId?: string; priceId?: string;
      currency?: string; currentPrice?: number; originId?: string;
      desactivated?: boolean; name?: string; images?: unknown;
    }[];
  } } };
};

export function extractDecathlonProduct(html: string, expected: DecathlonOffer): Omit<Extracted, "available"> & { priceId: string } {
  const product = (nextPageData(html) as DecathlonPage | null)?.props?.pageProps?.product;
  if (product?.modelId !== expected.modelId || product.partnerCountry !== "SG" || product.partnerName !== "DECATHLON") {
    throw new ExtractError("Decathlon model or marketplace changed", "name_mismatch");
  }
  const items = product.items?.filter((item) => item.modelId === expected.modelId &&
    item.skuId === expected.skuId && item.optionId === expected.optionId) ?? [];
  const [item] = items;
  if (items.length !== 1 || !item.name || !item.priceId || item.originId !== DECATHLON_FULFILLER) {
    throw new ExtractError("Decathlon SKU or offer could not be confirmed", "needs_variant");
  }
  if (item.desactivated !== false) throw new ExtractError("Decathlon SKU is not active", "out_of_stock");
  if (item.currency !== "SGD" || product.price?.currency !== "SGD") {
    throw new ExtractError("Decathlon price is not explicitly in SGD", "wrong_currency");
  }
  const price = strictPrice(item.currentPrice);
  if (price === null || price !== product.price.value) {
    throw new ExtractError("Decathlon SKU price disagrees with the product price", "layout_changed");
  }
  return {
    name: item.name, price, currency: "SGD", method: "decathlon", priceId: item.priceId,
    imageUrl: productImage(item.images),
  };
}

export function decathlonDeliveryRequest(expected: DecathlonOffer) {
  return {
    items: [{ fulfiller_id: DECATHLON_FULFILLER, sku_id: expected.skuId, option_id: expected.optionId }],
    fulfillment_types: [DECATHLON_DELIVERY],
    // The storefront's Singapore default at its Kallang store. Stock can vary by postcode.
    location_context: { country: "SG", coordinates: { lat: 1.3314, lng: 103.8669 }, radius: 600_000, postal_code: "397799" },
  };
}

export function decathlonShipsInStock(json: string, expected: DecathlonOffer, priceId: string): boolean {
  const data = JSON.parse(json) as {
    sku_id?: string;
    availabilities?: {
      fulfiller_id?: string; fulfillment_types?: string[];
      options?: {
        option_id?: string; condition?: string; discontinued?: boolean;
        offer_type?: string; quantity?: number; prices?: { price_id?: string }[];
      }[];
    }[];
  }[];
  if (!Array.isArray(data)) throw new ExtractError("Decathlon stock response has no inventory", "layout_changed");
  return data.filter((sku) => sku.sku_id === expected.skuId).some((sku) =>
    sku.availabilities?.some((source) => source.fulfiller_id === DECATHLON_FULFILLER &&
      source.fulfillment_types?.includes(DECATHLON_DELIVERY) &&
      source.options?.some((option) => option.option_id === expected.optionId && option.condition === "NEW" &&
        option.discontinued === false && option.offer_type === "SALE" && (option.quantity ?? 0) > 0 &&
        option.prices?.some((price) => price.price_id === priceId))),
  );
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

function nextPageData(html: string): unknown | null {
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
    imageUrl: productImage(p.images),
    promo: single ? single.description : conditional ? `Not counted: ${conditional.description}` : undefined,
  };
}

export function extractFairPrice(html: string, url: string): Extracted {
  const data = nextPageData(html);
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
    x.imageUrl ??= ld.imageUrl;
  } catch (e) {
    if (e instanceof ExtractError && e.kind === "layout_changed") throw e;
  }
  return x;
}

/** Every product on a FairPrice search page, with its page URL. */
export function fpSearchResults(html: string): { url: string; extracted: Extracted }[] {
  const data = nextPageData(html);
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

type ShopifyVariant = { id: number; title: string; price: number; compare_at_price: number | null; available: boolean; featured_image?: { src?: string } };

export function shopifyJsonUrl(url: string) {
  const u = new URL(url);
  const handle = u.pathname.match(/\/products\/([^/?#]+)/)?.[1];
  if (!handle) throw new ExtractError("Not a Shopify product URL");
  return `${u.origin}/products/${handle}.js`;
}

export function extractShopify(json: string, variantId?: number): Extracted {
  const p = JSON.parse(json) as { title: string; featured_image?: string; variants: ShopifyVariant[] };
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
    imageUrl: productImage(v.featured_image?.src ?? p.featured_image),
  };
}
