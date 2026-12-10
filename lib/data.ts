import seed from "../data/seed.json";

export type Group = "core" | "durables" | "optional";
export type Obs = {
  observedAt: string;
  price: number;
  retailer?: string | null;
  sourceUrl?: string | null;
  excludeFromDrops?: boolean;
  excludeReason?: string;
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

/** Latest observation that is usable for drop math (flagged PWP / wrong-model / spike prices excluded). */
export function latestValid(item: Item): Obs | null {
  const valid = item.history.filter((h) => !h.excludeFromDrops);
  return valid.length ? valid[valid.length - 1] : null;
}

/** 30-day high from valid observations only. */
export function high30(item: Item, asOf = new Date("2026-12-10T08:00:00+08:00")): number | null {
  const cutoff = asOf.getTime() - 30 * 24 * 3600 * 1000;
  const valid = item.history.filter((h) => !h.excludeFromDrops && new Date(h.observedAt).getTime() >= cutoff);
  return valid.length ? Math.max(...valid.map((h) => h.price)) : null;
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
 * Fixed / no-choice items never count as drops or savings.
 */
export function majorDrops(items: Item[]): Drop[] {
  const out: Drop[] = [];
  for (const item of items) {
    if (item.switchable !== "switchable") continue;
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

export function groupTotals(items: Item[]) {
  const totals = {} as Record<Group, { count: number; priced: number; total: number }>;
  (Object.keys(GROUP_META) as Group[]).forEach((g) => {
    const sub = items.filter((i) => i.group === g);
    const priced = sub.filter((i) => i.latest);
    totals[g] = {
      count: sub.length,
      priced: priced.length,
      total: priced.reduce((s, i) => s + (i.latest?.price ?? 0), 0),
    };
  });
  return totals;
}

export const fmt = (n: number) => `S$${n.toLocaleString("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-SG", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Singapore" });
