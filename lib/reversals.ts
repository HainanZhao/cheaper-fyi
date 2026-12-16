import { priceReview, type Item, type Reversal } from "./data";

export type ReversalGroup = { item: Item; events: Reversal[] };

export function groupReversals(items: Item[], asOf?: Date): ReversalGroup[] {
  return items.flatMap(item => {
    const events = priceReview(item, asOf).reversals.reverse();
    return events.length ? [{ item, events }] : [];
  }).sort((a, b) => b.events.length - a.events.length ||
    b.events[0].after.observedAt.localeCompare(a.events[0].after.observedAt));
}

// Public history at https://www.cheaper.fyi/item/14781, captured 16 Dec 2026.
// A dated case study for the empty state only. Never included in live counts,
// the catalogue, savings calculations or alerts.
const sourceUrl = "https://www.fairprice.com.sg/product/bcrs-life-pure-distilled-drinking-bottle-water-1-5l-13280984";
const readings: [string, number][] = [
  ["2026-12-14T15:58:40.766Z", 1],
  ["2026-12-14T16:18:45.301Z", 1],
  ["2026-12-14T16:39:31.860Z", 1],
  ["2026-12-14T17:06:11.758Z", 3],
  ["2026-12-15T13:14:19.527Z", 1],
  ["2026-12-15T17:06:05.599Z", 2.6],
  ["2026-12-16T07:55:14.414Z", 1],
];

export function archivedReversal(): ReversalGroup {
  const history = readings.map(([observedAt, price]) => ({
    observedAt, price, retailer: "FairPrice", sourceUrl,
    imageSourceUrl: "https://media.nedigital.sg/fairprice/fpol/media/images/product/XL/13280984_XL1_20260928T114124.jpg",
  }));
  return groupReversals([{
    id: 14781, name: "Life Pure Distilled Drinking Bottle Water", category: "Groceries",
    group: "core", unit: "1.5L", switchable: "switchable", history, latest: history.at(-1),
  }], new Date("2026-12-16T12:00:00Z"))[0];
}
