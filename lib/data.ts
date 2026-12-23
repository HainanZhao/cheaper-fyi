import { fmt, fmtDate } from "./format";
export { fmt, fmtDate };
import seed from "../data/seed.json";
import { describeSource } from "./sources";
import { hasDb, query } from "./db";
import { perMonth } from "./usage";

export type Group = "core" | "durables" | "optional";
export type Obs = {
  observedAt: string;
  price: number;
  retailer?: string | null;
  sourceUrl?: string | null;
  excludeFromDrops?: boolean;
  excludeReason?: string;
  /** Set when the price was read from a pinned official page by the daily refresh. */
  method?: string | null;
  note?: string | null;
  imageHash?: string;
  /** Direct Blob CDN URL once the photo has been moved out of Postgres. */
  imageBlobUrl?: string;
  /** The retailer's own image URL, proxied and cached by /api/photo. */
  imageSourceUrl?: string;
  regularPrice?: number;
};
export type Item = {
  id: number;
  name: string;
  category: string;
  unit: string;
  group: Group;
  switchable: "switchable" | "fixed";
  history: Obs[];
  latest?: { observedAt: string; price: number; retailer: string; sourceUrl: string } | null;
};

export const GROUP_META: Record<Group, { label: string; description: string }> = {
  core: {
    label: "Core monthly",
    description:
      "Recurring groceries, household, utilities, telecom and transport. This is the headline basket.",
  },
  durables: {
    label: "Durables & occasional",
    description:
      "One-off purchases — aircon, fridge, washer, phone, shoes. Never summed into the daily basket total.",
  },
  optional: {
    label: "Optional — car / baby / childcare",
    description: "Only counts for families with a car, a baby, or a child in preschool.",
  },
};

export function getItems(): Item[] {
  return (seed as unknown as { items: Item[] }).items;
}

// Keep verified additions visible until the live scan first registers them.
const scannedSnapshotItems = getItems().filter((item) => item.history.some((observation) => observation.method));
const scannedSnapshotById = new Map(scannedSnapshotItems.map((item) => [item.id, item]));

type ItemRow = { id: number; name: string; category: string; unit: string; grp: Group; switchable: Item["switchable"] };
type ObsRow = {
  item_id: number; observed_at: Date; price_sgd: string; retailer: string | null; source_url: string | null;
  exclude_from_drops: boolean; exclude_reason: string | null; method: string | null; note: string | null;
  image_hash?: string | null;
  image_source_url?: string | null;
  image_blob_url?: string | null;
  regular_price_sgd?: string | null;
};

const ITEMS = "SELECT id, name, category, unit, grp, switchable FROM items";
const OBSERVATIONS = "SELECT o.*, p.blob_url AS image_blob_url FROM observations o LEFT JOIN product_images p ON p.hash = o.image_hash";
const DAY = 86_400_000;

/** Items with history from Postgres when connected, else the bundled snapshot. */
export async function loadItems(): Promise<Item[]> {
  return hasDb() ? withSeedItems(await loadLiveItems()) : getItems();
}

/**
 * Database items only. With `previous`, reads just the newer observations and
 * keeps the rest of its history. Rows carry their scan's start time but are
 * saved when it ends, so re-read a day of overlap.
 */
export async function loadLiveItems(previous?: { savedAt: number; items: Item[] }): Promise<Item[]> {
  const since = previous ? new Date(previous.savedAt - DAY).toISOString() : null;
  const [rows, obs] = await Promise.all([
    query<ItemRow>(`${ITEMS} ORDER BY id`),
    since
      ? query<ObsRow>(`${OBSERVATIONS} WHERE o.observed_at >= $1 ORDER BY o.observed_at`, [since])
      : query<ObsRow>(`${OBSERVATIONS} ORDER BY o.observed_at`),
  ]);
  const older = new Map(previous?.items.map((item) => [item.id, item.history.filter((h) => h.observedAt < since!)]));
  return groupItems(rows, obs, older);
}

/** Only items whose price moved in the 30-day drop window (plus its lead-in): all that alerts can use. */
export async function loadChangedItems(): Promise<Item[]> {
  if (!hasDb()) return getItems();
  const ids = (await query<{ item_id: number }>(
    `SELECT item_id FROM observations WHERE observed_at >= NOW() - INTERVAL '36 days'
      GROUP BY item_id HAVING MIN(price_sgd) < MAX(price_sgd)`,
  )).map((row) => row.item_id);
  if (!ids.length) return [];
  const [rows, obs] = await Promise.all([
    query<ItemRow>(`${ITEMS} WHERE id = ANY($1::integer[]) ORDER BY id`, [ids]),
    query<ObsRow>(`${OBSERVATIONS} WHERE o.item_id = ANY($1::integer[]) ORDER BY o.observed_at`, [ids]),
  ]);
  return groupItems(rows, obs);
}

function groupItems(rows: ItemRow[], obs: ObsRow[], older?: Map<number, Obs[]>): Item[] {
  const byItem = new Map<number, Obs[]>();
  for (const row of obs) {
    const history = byItem.get(row.item_id);
    if (history) history.push(toObs(row));
    else byItem.set(row.item_id, [toObs(row)]);
  }
  return rows.map((row) => toItem(row, [...older?.get(row.id) ?? [], ...byItem.get(row.id) ?? []]));
}

/** Use bundled prices for items the scan has not recorded yet. */
export function withSeedItems(live: Item[]): Item[] {
  const liveIds = new Set(live.map((item) => item.id));
  return [
    ...live.map(withSeedHistory),
    ...scannedSnapshotItems.filter((item) => !liveIds.has(item.id)),
  ].sort((a, b) => a.id - b.id);
}

// A scan can register a catalog item before it records the first observation.
function withSeedHistory(item: Item): Item {
  return (!item.history.length && scannedSnapshotById.get(item.id)) || item;
}

export async function loadItem(id: number): Promise<Item | undefined> {
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2_147_483_647) return undefined;
  if (!hasDb()) return getItems().find((item) => item.id === id);
  const [[row], obs] = await Promise.all([
    query<ItemRow>(`${ITEMS} WHERE id = $1`, [id]),
    query<ObsRow>(`${OBSERVATIONS} WHERE o.item_id = $1 ORDER BY o.observed_at`, [id]),
  ]);
  return row ? withSeedHistory(toItem(row, obs.map(toObs))) : scannedSnapshotById.get(id);
}

function toObs(observation: ObsRow): Obs {
  return {
    observedAt: new Date(observation.observed_at).toISOString(),
    price: Number(observation.price_sgd),
    retailer: observation.retailer,
    sourceUrl: observation.source_url,
    excludeFromDrops: observation.exclude_from_drops,
    excludeReason: observation.exclude_reason ?? undefined,
    method: observation.method,
    note: observation.note,
    imageHash: observation.image_hash ?? undefined,
    imageBlobUrl: observation.image_blob_url ?? undefined,
    imageSourceUrl: observation.image_source_url ?? undefined,
    regularPrice: observation.regular_price_sgd == null ? undefined : Number(observation.regular_price_sgd),
  };
}

function toItem(row: ItemRow, history: Obs[]): Item {
  const last = history.findLast((h) => h.retailer && h.sourceUrl);
  return {
    id: row.id, name: row.name, category: row.category, unit: row.unit, group: row.grp, switchable: row.switchable,
    history,
    latest: last && last.retailer && last.sourceUrl
      ? { observedAt: last.observedAt, price: last.price, retailer: last.retailer, sourceUrl: last.sourceUrl }
      : null,
  };
}

// Judge historical snapshots against their export time and live data against today.
const asOfNow = () => (hasDb() ? new Date() : new Date(seed.exportedAt));

/**
 * Observations comparable with the latest one. Once an item is read from a pinned
 * official page, only that page's history counts — older prices may be a different
 * product or shop, and comparing them would invent drops.
 */
export function comparableHistory(item: Item): Obs[] {
  const last = item.history[item.history.length - 1];
  if (!last?.method) return item.history;
  return item.history.filter((h) => h.method && h.sourceUrl === last.sourceUrl);
}

/** Latest observation that is usable for drop math (flagged PWP / wrong-model / spike prices excluded). */
export function latestValid(item: Item): Obs | null {
  const valid = comparableHistory(item).filter((h) => !h.excludeFromDrops);
  return valid.length ? valid[valid.length - 1] : null;
}

export type Reversal = { before: Obs; peak: Obs; after: Obs; days: number };

const dayMs = 86_400_000;
const sgDay = (obs: Obs) => Math.floor((Date.parse(obs.observedAt) + 8 * 3600_000) / dayMs);

/** Keep the full chart, but never use a brief, reversed increase as the savings baseline. */
export function priceReview(item: Item, asOf = asOfNow()) {
  const cutoff = asOf.getTime() - 30 * dayMs;
  // Include the lead-in even when the spike straddles the window boundary.
  const series = comparableHistory(item).filter(h => Date.parse(h.observedAt) >= cutoff - 5 * dayMs && Date.parse(h.observedAt) <= asOf.getTime());
  // A price that keeps jumping back up after every fall is feed noise or a
  // rotating promo, not a real cut. Two separate rises over 15% in the window
  // mean there is no trustworthy "was" price to measure a drop against.
  const volatile = (() => {
    let level = 0;
    let rises = 0;
    for (const h of series) {
      if (!(h.price > 0)) continue;
      if (!level) { level = h.price; continue; }
      if (h.price >= level * 1.15) { rises++; level = h.price; }
      else if (h.price <= level * 0.85) level = h.price;
      if (rises >= 2) return true;
    }
    return false;
  })();
  const spikes = new Set<Obs>();
  const reversals: Reversal[] = [];
  const latest = series.at(-1);
  for (let i = 1; i < series.length - 1; i++) {
    const before = series[i - 1];
    const first = series[i];
    if (!before.sourceUrl || !before.retailer || before.excludeFromDrops || before.price <= 0 ||
        before.sourceUrl !== latest?.sourceUrl || before.retailer !== latest.retailer ||
        Math.round(first.price * 100) * 100 < Math.round(before.price * 100) * 105) continue;
    let peak = first;
    for (let j = i; j < series.length; j++) {
      const obs = series[j];
      const days = sgDay(obs) - sgDay(first);
      if (days > 3 || sgDay(obs) - sgDay(series[j - 1]) > 1 || obs.excludeFromDrops || obs.price <= 0 ||
          obs.sourceUrl !== before.sourceUrl || obs.retailer !== before.retailer) break;
      if (obs.price > peak.price) peak = obs;
      if (obs.price > before.price * 1.01) continue;
      if (Date.parse(obs.observedAt) > Date.parse(first.observedAt) && Date.parse(obs.observedAt) >= cutoff) {
        for (let k = i; k < j; k++) spikes.add(series[k]);
        reversals.push({ before, peak, after: obs, days });
        i = j;
      }
      break;
    }
  }
  const reversal = reversals.at(-1);
  // Feed and product-page prices can differ even for the same SKU. Display
  // both in history, but use only like-for-like checks to measure savings.
  const trusted = series.findLast(h => !h.excludeFromDrops);
  const valid = series.filter(h => !h.excludeFromDrops && !spikes.has(h) && Date.parse(h.observedAt) >= cutoff &&
    (h.method === "feed") === (trusted?.method === "feed") &&
    (!h.retailer || !trusted?.retailer || h.retailer === trusted.retailer) &&
    (!h.sourceUrl || !trusted?.sourceUrl || h.sourceUrl === trusted.sourceUrl));
  let high = valid.length ? Math.max(...valid.map(h => h.price)) : null;
  // An older, higher price must not turn a return to normal into a new deal.
  if (reversal && high !== null) {
    const baseline = reversal.before.price;
    const since = series.slice(series.indexOf(reversal.after));
    if (since.every(h => h.excludeFromDrops || h.price <= baseline * 1.01)) {
      high = Math.min(high, baseline);
    }
  }
  if (volatile) high = null;
  return { high, reversal, reversals };
}

export function high30(item: Item, asOf = asOfNow()): number | null {
  return priceReview(item, asOf).high;
}

/** Price was read from the named retailer's own website, not a blog or deal aggregator. */
export function hasOfficialSource(item: Item): boolean {
  return !!describeSource(item.latest?.retailer, item.latest?.sourceUrl)?.official;
}

export type Drop = {
  item: Item;
  high: number;
  latest: number;
  pct: number;
  saving: number;
  /** When the current price level began, so a card can say how old the drop is. */
  startedAt: string;
};

/**
 * Start of the current price level: walk back while the same shop's price stayed
 * within 0.5%. A drop that began a week ago is not "new" any more.
 */
export function priceLevelStart(item: Item): string | null {
  const latest = latestValid(item);
  if (!latest) return null;
  // Look across every observation from the same shop, not just the current URL:
  // a stand-in or re-pin would otherwise restart the clock and make an old drop
  // look new every day.
  const series = item.history.filter((h) => !h.excludeFromDrops && (h.retailer ?? "") === (latest.retailer ?? ""));
  let start = latest.observedAt;
  for (let i = series.length - 2; i >= 0; i--) {
    if (Math.abs(series[i].price - latest.price) / latest.price > 0.005) break;
    start = series[i].observedAt;
  }
  return start;
}

/** Whole days since an ISO timestamp. */
export function daysSince(iso: string, asOf = asOfNow()): number {
  return Math.floor((asOf.getTime() - new Date(iso).getTime()) / 86_400_000);
}

export function priceDrop(item: Item): Drop | null {
  if (item.switchable !== "switchable" || !hasOfficialSource(item)) return null;
  const latest = latestValid(item);
  const high = high30(item);
  if (!latest || high === null || latest.price >= high) return null;
  const saving = high - latest.price;
  return { item, high, latest: latest.price, pct: (saving / high) * 100, saving, startedAt: priceLevelStart(item) ?? latest.observedAt };
}

/** A current FairPrice single-item discount with a published shelf price. */
export function shelfPriceDrop(item: Item, asOf = asOfNow()): Drop | null {
  const latest = item.history.at(-1);
  if (!latest || latest.excludeFromDrops || item.switchable !== "switchable" || !hasOfficialSource(item)) return null;
  if (latest.method !== "fairprice" || latest.sourceUrl !== item.latest?.sourceUrl ||
      !/^Buy 1\s+.+\s@\s*\$[\d.]+/i.test(latest.note ?? "") ||
      !(Date.parse(latest.observedAt) >= asOf.getTime() - 86_400_000)) return null;
  const review = priceReview(item, asOf);
  if (review.reversal && review.high !== null && (latest.regularPrice ?? 0) > review.high) return null;
  const high = latest.regularPrice;
  if (high === undefined || !Number.isFinite(high) || high <= latest.price || latest.price <= 0) return null;
  const saving = high - latest.price;
  return { item, high, latest: latest.price, pct: (saving / high) * 100, saving, startedAt: latest.observedAt };
}

/**
 * A deal the shop itself advertises (for example a Lazada strike-through price).
 * This is the seller's claim, not a tracked price drop, and stays out of the
 * "Real price drops" board; it is only for the shop-claims section while fresh.
 */
export function claimedDiscount(item: Item, asOf = asOfNow()): Drop | null {
  if (item.switchable !== "switchable") return null;
  const latest = latestValid(item);
  if (!latest || latest.excludeFromDrops) return null;
  const high = latest.regularPrice;
  if (high === undefined || !Number.isFinite(high) || high <= latest.price || latest.price <= 0) return null;
  if (Date.parse(latest.observedAt) < asOf.getTime() - 36 * 3600_000) return null;
  const saving = high - latest.price;
  return { item, high, latest: latest.price, pct: (saving / high) * 100, saving, startedAt: latest.observedAt };
}

/** What a typical household saves per month at this price: saving per purchase × purchases a month. */
export function monthlySaving(drop: Drop): number {
  return drop.saving * perMonth(drop.item.id);
}

/** Biggest monthly saving first; percentage breaks ties (e.g. items with no usage assumption). */
export const byMonthlySaving = (a: Drop, b: Drop) => monthlySaving(b) - monthlySaving(a) || b.pct - a.pct;

export function topDropOn(drops: Drop[], date: string, order = byMonthlySaving): Drop | undefined {
  const day = fmtDate(date);
  return drops.filter(({ item }) => {
    const checked = latestValid(item)?.observedAt;
    return checked && checked === item.history.at(-1)?.observedAt && fmtDate(checked) === day;
  }).sort(order)[0];
}

/**
 * Major drop = Switchable item, latest valid price 15%+ below its 30-day high.
 * A drop only counts for the same model at the same retailer, at a current
 * price. Flagged observations (expired promo, PWP, wrong-model price,
 * one-day spike) are excluded from both the high and the latest price.
 * Fixed / no-choice items never count as drops or savings, nor do prices
 * sourced from third-party sites rather than the retailer's own.
 */
export function majorDrops(items: Item[]): Drop[] {
  const out: Drop[] = [];
  for (const item of items) {
    const drop = priceDrop(item);
    if (drop && Math.round(drop.latest * 100) * 100 <= Math.round(drop.high * 100) * 85) out.push(drop);
  }
  return out.sort((a, b) => b.pct - a.pct);
}

/** Whole days since the latest trusted price; snapshot dates never freeze this staleness signal. */
export function daysSinceLatest(item: Item): number | null {
  const latest = latestValid(item);
  if (!latest) return null;
  return Math.max(0, Math.floor((Date.now() - new Date(latest.observedAt).getTime()) / 86_400_000));
}

/** Monthly cost of an item for a typical household, from its latest trusted price. */
export function monthlyCost(item: Item): number | null {
  const price = latestValid(item)?.price;
  return price === undefined ? null : price * perMonth(item.id);
}

/** Per-basket monthly cost: one-off items are spread over their lifespan, not added at full price. */
export function groupTotals(items: Item[]) {
  const totals = {} as Record<Group, { count: number; priced: number; total: number }>;
  (Object.keys(GROUP_META) as Group[]).forEach((g) => {
    const sub = items.filter((i) => i.group === g);
    const costs = sub.map(monthlyCost).filter((c): c is number => c !== null);
    totals[g] = { count: sub.length, priced: costs.length, total: costs.reduce((s, c) => s + c, 0) };
  });
  return totals;
}

export type Catch = {
  item: Item;
  title: string;
  looked: { from: number; to: number };
  real: string;
  realIsSaving: boolean;
  why: string;
};

const pctChange = (from: number, to: number) => ((to - from) / from) * 100;

/**
 * Price moves a naive tracker would have reported but we rejected in the last 7 days:
 * flagged observations (wrong model, PWP, spikes, stale catalogues) and big drops
 * that only appear on third-party sites.
 */
export function caughtThisWeek(items: Item[], asOf = asOfNow()): Catch[] {
  const since = asOf.getTime() - 7 * 24 * 3600 * 1000;
  const out: Catch[] = [];
  for (const item of items) {
    const hist = [...comparableHistory(item)].sort((a, b) => a.observedAt.localeCompare(b.observedAt));
    const flagged = hist.filter((h) => h.excludeFromDrops && new Date(h.observedAt).getTime() >= since).pop();
    const latest = latestValid(item);

    if (flagged) {
      const isNewest = flagged === hist[hist.length - 1];
      if (isNewest) {
        const prior = hist.filter((h) => !h.excludeFromDrops && h.observedAt < flagged.observedAt).pop();
        if (!prior) continue;
        // A bogus price rise isn't a fake deal; it stays flagged on the item itself.
        if (flagged.price >= prior.price) continue;
        out.push({
          item,
          title: "Not a real shelf price",
          looked: { from: prior.price, to: flagged.price },
          real: `Last trusted price: ${fmt(prior.price)}`,
          realIsSaving: false,
          why: flagged.excludeReason ?? "",
        });
      } else if (latest && flagged.price > latest.price) {
        const high = high30(item);
        const realPct = high && latest.price < high ? pctChange(high, latest.price) : 0;
        out.push({
          item,
          title: "Unreliable “was” price",
          looked: { from: flagged.price, to: latest.price },
          real: realPct <= -1 ? `Really −${Math.abs(realPct).toFixed(0)}%, save ${fmt(high! - latest.price)}` : "Really: no drop",
          realIsSaving: realPct <= -1,
          why: flagged.excludeReason ?? "",
        });
      }
      continue;
    }

    // Big drops we can't confirm on the retailer's own site.
    if (item.switchable === "switchable" && latest && !hasOfficialSource(item)) {
      const high = high30(item);
      const src = describeSource(item.latest?.retailer, item.latest?.sourceUrl);
      if (high && src && latest.price < high * 0.85) {
        out.push({
          item,
          title: "Couldn’t confirm",
          looked: { from: high, to: latest.price },
          real: `Not on ${item.latest?.retailer}’s own site`,
          realIsSaving: false,
          why: `This price came from ${src.host}, not the shop. We only count prices we can see at the shop itself.`,
        });
      }
    }
  }
  // Most misleading first.
  return out.sort((a, b) => a.looked.to / a.looked.from - b.looked.to / b.looked.from);
}

export const fmtPct = (from: number, to: number) => {
  const p = pctChange(from, to);
  return `${p > 0 ? "+" : "−"}${Math.abs(p).toFixed(0)}%`;
};
