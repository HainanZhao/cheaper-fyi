import data from "../data/popularity.json";

// [review count, average rating, best position on a FairPrice popularity-sorted shelf]
const FAIRPRICE = data.fairprice as unknown as Record<string, [number, number, number]>;

/** The original catalogue: everyday needs picked by hand rather than harvested. */
const HAND_PICKED_BELOW = 100;
/** Drinks the shops' own menus call all-time favourites or bestsellers. */
const SHOP_BESTSELLERS = new Set([105, 115, 151, 152, 161]);
/** Reviews at which an item counts as a household name. */
const MANY_REVIEWS = 2000;

/** FairPrice product number at the end of a slug or URL; slugs get reworded, numbers don't. */
export function skuOf(slug: string | null | undefined): string | null {
  return slug?.match(/(?:^|[-/])(\d{6,})\/?$/)?.[1] ?? null;
}

/**
 * How likely shoppers are to care about an item, from 0 to 1. Reviews stand in for
 * sales, on a log scale so one blockbuster does not drown out ordinary staples.
 */
export function popularity(id: number, sourceUrl?: string | null): number {
  const floor = id < HAND_PICKED_BELOW ? 0.6 : SHOP_BESTSELLERS.has(id) ? 0.5 : 0;
  const sku = sourceUrl?.includes("fairprice.com.sg/") ? skuOf(sourceUrl) : null;
  const signals = sku ? FAIRPRICE[sku] : undefined;
  if (!signals) return floor;
  const [reviews, , rank] = signals;
  const demand = Math.min(1, Math.log1p(reviews) / Math.log1p(MANY_REVIEWS));
  const shelf = 10 / (9 + rank);
  return Math.max(floor, 0.75 * demand + 0.25 * shelf);
}

type Ranked = { id: number; latest?: { sourceUrl: string } | null };
export const itemPopularity = (item: Ranked) => popularity(item.id, item.latest?.sourceUrl);

/** Most popular first. Scores each item once, since catalogues run to thousands. */
export function byPopularity<T extends Ranked>(items: T[]): T[] {
  return items.map(item => ({ item, score: itemPopularity(item) }))
    .sort((a, b) => b.score - a.score || a.item.id - b.item.id).map(({ item }) => item);
}

/** A deep discount on something people buy beats a deeper one on something they don't. */
export const dealScore = (drop: { pct: number; item: Ranked }) => drop.pct * (0.3 + itemPopularity(drop.item));
