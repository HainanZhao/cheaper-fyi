/**
 * Lazada Singapore's public catalogue endpoint returns the same JSON the search
 * page renders (`/catalog/?ajax=true&q=...`). Each row carries the current
 * price and the seller's own "original price" strike-through, which is a shop
 * claim rather than a tracked price history.
 */

export type LazadaDeal = {
  itemId: string;
  name: string;
  url: string;
  price: number;
  originalPrice: number;
  imageUrl?: string;
  seller?: string;
  reviews?: number;
};

type LazadaItem = {
  itemId?: string | number;
  name?: string;
  itemUrl?: string;
  price?: string | number;
  originalPrice?: string | number;
  inStock?: boolean;
  image?: string;
  sellerName?: string;
  review?: string | number;
};

export function parseLazadaSearch(data: unknown): LazadaDeal[] {
  const items = (data as { mods?: { listItems?: LazadaItem[] } } | null)?.mods?.listItems;
  if (!Array.isArray(items)) return [];
  const out: LazadaDeal[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const itemId = String(item.itemId ?? "").trim();
    const name = (item.name ?? "").trim();
    const price = Number(item.price);
    const originalPrice = Number(item.originalPrice);
    const link = (item.itemUrl ?? "").trim();
    if (!itemId || seen.has(itemId) || !name || !link) continue;
    if (!item.inStock || !(price > 0) || !(originalPrice > price)) continue;
    seen.add(itemId);
    out.push({
      itemId, name, price, originalPrice,
      url: link.startsWith("//") ? `https:${link}` : link,
      imageUrl: item.image || undefined,
      seller: item.sellerName || undefined,
      reviews: Number(item.review) || 0,
    });
  }
  return out;
}

export function discountPct(deal: LazadaDeal): number {
  return ((deal.originalPrice - deal.price) / deal.originalPrice) * 100;
}

/** A deal with many reviews is a better pick than an unknown listing with an inflated "was" price. */
export function dealScore(deal: LazadaDeal): number {
  return discountPct(deal) * Math.log10(2 + (deal.reviews ?? 0));
}

export async function fetchLazadaDeals(query: string): Promise<LazadaDeal[]> {
  const res = await fetch(`https://www.lazada.sg/catalog/?ajax=true&q=${encodeURIComponent(query)}`, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      Accept: "application/json, text/plain, */*",
      "Accept-Language": "en-SG,en;q=0.9",
      "Referer": "https://www.lazada.sg/",
      "X-Requested-With": "XMLHttpRequest",
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Lazada search returned HTTP ${res.status}`);
  const body = await res.text();
  if (!body.trimStart().startsWith("{")) throw new Error("Lazada showed a captcha instead of results — retry later");
  return parseLazadaSearch(JSON.parse(body));
}
