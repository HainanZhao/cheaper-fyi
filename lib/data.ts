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

type ItemRow = { id: number; name: string; category: string; unit: string; grp: Group; switchable: Item["switchable"] };
type ObsRow = {
  item_id: number; observed_at: Date; price_sgd: string; retailer: string | null; source_url: string | null;
  exclude_from_drops: boolean; exclude_reason: string | null; method: string | null; note: string | null;
};

/** Items with history from Postgres when connected, else the bundled snapshot. */
export async function loadItems(): Promise<Item[]> {
  if (!hasDb()) return getItems();
  const [rows, obs] = await Promise.all([
    query<ItemRow>("SELECT id, name, category, unit, grp, switchable FROM items ORDER BY id"),
    query<ObsRow>("SELECT * FROM observations ORDER BY observed_at"),
  ]);
  return rows.map((r) => {
    const history: Obs[] = obs
      .filter((o) => o.item_id === r.id)
      .map((o) => ({
        observedAt: new Date(o.observed_at).toISOString(),
        price: Number(o.price_sgd),
        retailer: o.retailer,
        sourceUrl: o.source_url,
        excludeFromDrops: o.exclude_from_drops,
        excludeReason: o.exclude_reason ?? undefined,
        method: o.method,
        note: o.note,
      }));
    const last = [...history].reverse().find((h) => h.retailer && h.sourceUrl);
    return {
      id: r.id, name: r.name, category: r.category, unit: r.unit, group: r.grp, switchable: r.switchable, history,
      latest: last ? { observedAt: last.observedAt, price: last.price, retailer: last.retailer!, sourceUrl: last.sourceUrl! } : null,
    };
  });
}

// The bundled snapshot is frozen at 10 Dec; live data is judged against today.
const asOfNow = () => (hasDb() ? new Date() : new Date("2026-12-10T08:00:00+08:00"));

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

/** 30-day high from valid observations only. */
export function high30(item: Item, asOf = asOfNow()): number | null {
  const cutoff = asOf.getTime() - 30 * 24 * 3600 * 1000;
  const valid = comparableHistory(item).filter((h) => !h.excludeFromDrops && new Date(h.observedAt).getTime() >= cutoff);
  return valid.length ? Math.max(...valid.map((h) => h.price)) : null;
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
};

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
    if (item.switchable !== "switchable" || !hasOfficialSource(item)) continue;
    const latest = latestValid(item);
    const high = high30(item);
    if (!latest || high === null) continue;
    if (latest.price < high * 0.85) {
      out.push({
        item,
        high,
        latest: latest.price,
        pct: ((high - latest.price) / high) * 100,
        saving: high - latest.price,
      });
    }
  }
  return out.sort((a, b) => b.pct - a.pct);
}

/** Whole days since the item's latest price was seen (stale prices get flagged on the site). */
export function daysSinceLatest(item: Item): number | null {
  if (!item.latest) return null;
  return Math.floor((asOfNow().getTime() - new Date(item.latest.observedAt).getTime()) / 86_400_000);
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

export const fmt = (n: number) => `S$${n.toLocaleString("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-SG", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Singapore" });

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
          title: "Fake “was” price",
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
