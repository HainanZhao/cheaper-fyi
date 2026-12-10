import { ExtractError, type Extracted } from "./extract";

function attr(tag: string, name: string): string | undefined {
  return tag.match(new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, "i"))?.[1];
}

function decode(value: string): string {
  return value.replace(/&#(x[0-9a-f]+|\d+);|&amp;|&quot;|&nbsp;/gi, (entity, numeric?: string) => {
    if (numeric) {
      const code = /^x/i.test(numeric) ? parseInt(numeric.slice(1), 16) : Number(numeric);
      return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    }
    return entity === "&amp;" ? "&" : entity === "&quot;" ? '"' : " ";
  }).replace(/\s+/g, " ").trim();
}

export function extractGainCity(html: string, sku: string): Extracted {
  const skus = [...new Set(Array.from(html.matchAll(/<div\b[^>]*\bitemprop=["']sku["'][^>]*>([^<]+)<\/div>/gi),
    ([, value]) => decode(value)))];
  if (skus.length !== 1 || skus[0] !== sku) {
    throw new ExtractError("Gain City product SKU could not be confirmed", "name_mismatch");
  }

  const meta = Array.from(html.matchAll(/<meta\b[^>]*>/gi), ([tag]) => tag);
  const property = (name: string) => attr(meta.find((tag) => attr(tag, "property") === name) ?? "", "content");
  const markup = (name: string) => meta.filter((tag) => attr(tag, "itemprop") === name);
  const currency = property("product:price:currency");
  const markupCurrency = markup("priceCurrency");
  if (currency !== "SGD" || !markupCurrency.length || markupCurrency.some((tag) => attr(tag, "content") !== "SGD")) {
    throw new ExtractError("Gain City price is not explicitly in SGD", "wrong_currency");
  }

  const amount = property("product:price:amount") ?? "";
  const price = Number(amount);
  const final = Array.from(html.matchAll(/<span\b[^>]*\bdata-price-type=["']finalPrice["'][^>]*>/gi), ([tag]) => tag);
  if (!/^\d+(?:\.\d{1,2})?$/.test(amount) || price <= 0 ||
    final.length !== 1 || Number(attr(final[0], "data-price-amount")) !== price) {
    throw new ExtractError("Gain City public price fields are missing or disagree", "layout_changed");
  }

  const availability = Array.from(html.matchAll(/<link\b[^>]*\bitemprop=["']availability["'][^>]*>/gi), ([tag]) => tag);
  const available = availability.length > 0 && availability.every((tag) =>
    /^https?:\/\/schema\.org\/InStock$/i.test(attr(tag, "href") ?? ""));
  const title = property("og:title") ?? "";
  if (!title) throw new ExtractError("Gain City product name is missing", "layout_changed");

  const image = property("og:image") ?? attr(markup("image")[0] ?? "", "content");
  return {
    name: decode(title),
    price,
    currency,
    available,
    method: "gaincity",
    imageUrl: image && /\/media\/catalog\/product\//.test(image) ? decode(image) : undefined,
  };
}
