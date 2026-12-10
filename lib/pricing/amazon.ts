import { ExtractError, type Extracted } from "./extract";

export type AmazonOffer = { asin: string; merchantId: string };

function attributes(tag: string) {
  return Object.fromEntries(Array.from(tag.matchAll(/\s([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g),
    ([, name, double, single]) => [name, double ?? single]));
}

function productText(text: string) {
  const entities: Record<string, string> = { "&amp;": "&", "&quot;": '"', "&#39;": "'", "&nbsp;": " " };
  return text.replace(/&(?:amp|quot|#39|nbsp);/g, (entity) => entities[entity]).trim();
}

export function extractAmazon(html: string, expected: AmazonOffer): Extracted {
  // Only the public one-time purchase form, never recommendation tiles or offers from other sellers.
  const offer = html.match(/<form\b[^>]*\bid=["']addToCart["'][^>]*>([\s\S]*?)<\/form>/i)?.[1] ?? "";
  const inputs = Array.from(offer.matchAll(/<input\b[^>]*>/gi), ([tag]) => ({ tag, fields: attributes(tag) }));
  const addToCart = inputs.find((input) => input.fields.id === "add-to-cart-button");
  if (!addToCart || /\sdisabled(?:\s|=|\/?>)/i.test(addToCart.tag)) {
    throw new ExtractError("No purchasable Amazon offer on the page", "out_of_stock");
  }

  const value = (name: string) => inputs.find((input) => input.fields.name === name)?.fields.value;
  if (value("items[0.base][asin]") !== expected.asin || value("merchantID") !== expected.merchantId) {
    throw new ExtractError("Amazon product or seller changed", "name_mismatch");
  }
  const condition = offer.match(/<div\b[^>]*\bid=["']conditionGuideFeature_feature_div["'][^>]*>([\s\S]*?)<\/div>/i)?.[1];
  if (value("isMerchantExclusive") !== "0" || value("isAddon") !== "0" || value("usePrimeHandler") !== "0" ||
    condition?.trim()) {
    throw new ExtractError("Amazon offer has purchase or item-condition restrictions");
  }

  const availability = offer.match(/<span\b[^>]*\bclass=["'][^"']*\bprimary-availability-message\b[^"']*["'][^>]*>([^<]*)<\/span>/i)?.[1]?.trim();
  if (!availability || !/^(in stock\.?|only \d+ left in stock\.)$/i.test(availability)) {
    throw new ExtractError("Amazon stock was not confirmed", "out_of_stock");
  }
  const currency = value("items[0.base][customerVisiblePrice][currencyCode]");
  if (currency !== "SGD") throw new ExtractError("Amazon offer is not priced in SGD", "wrong_currency");

  const priceText = value("items[0.base][customerVisiblePrice][amount]") ?? "";
  const corePrice = html.match(/<div\b[^>]*\bid=["']corePrice_feature_div["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] ?? "";
  const display = corePrice.match(/<span\b[^>]*\bapex-pricetopay-value\b[^>]*>\s*<span\b[^>]*\ba-offscreen\b[^>]*>([^<]+)<\/span>/i)?.[1]?.trim();
  const price = Number(priceText);
  if (!/^\d+(?:\.\d{1,2})?$/.test(priceText) || !Number.isFinite(price) || price <= 0 || !display?.startsWith("S$") ||
    Number(display.slice(2).replaceAll(",", "")) !== price) {
    throw new ExtractError("Amazon price fields are missing or disagree", "layout_changed");
  }

  const title = html.match(/<span\b[^>]*\bid=["']productTitle["'][^>]*>([^<]+)<\/span>/i)?.[1] ?? "";
  const imageTag = html.match(/<img\b[^>]*\bid=["']landingImage["'][^>]*>/i)?.[0];
  return {
    name: productText(title),
    price,
    currency,
    available: true,
    method: "amazon",
    imageUrl: imageTag ? attributes(imageTag).src : undefined,
  };
}
