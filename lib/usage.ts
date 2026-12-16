import { fmt } from "./format";
import usage from "../data/usage.json";

type Usage = { perMonth?: number; lastsYears?: number; qty?: number; label?: string };
const ITEMS = (usage as { items: Record<string, Usage> }).items;

export const HOUSEHOLD = (usage as { household: string }).household;
export const DISCOVERED_ITEM_START = 10_000;

/** How many of this item a household pays for per month (1 if no assumption set). */
export function perMonth(itemId: number): number {
  const u = ITEMS[String(itemId)];
  if (!u) return itemId >= DISCOVERED_ITEM_START ? 0 : 1;
  const base = u.lastsYears ? 1 / (u.lastsYears * 12) : (u.perMonth ?? 1);
  return base * (u.qty ?? 1);
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Plain-language buying pattern, e.g. "lasts 10 years" or "2 a month". */
export function usageLabel(itemId: number, unit: string): string {
  const u = ITEMS[String(itemId)];
  if (!u) return "";
  if (u.label) return u.lastsYears ? `${u.label}, each lasts ${plural(u.lastsYears, "year")}` : u.label;
  if (u.lastsYears) return `lasts about ${plural(u.lastsYears, "year")}`;
  const n = u.perMonth ?? 1;
  if (/per month/.test(unit) && n === 1) return "monthly bill";
  if (n >= 1) return `${n} a month`;
  return `one every ${Math.round(1 / n)} months`;
}

export function detailUsage(id: number, unit: string, price: number | null): string | undefined {
  const usage = usageLabel(id, unit);
  const frequency = perMonth(id);
  if (!usage || price === null || frequency <= 0 || frequency === 1) return;
  return `${usage[0].toUpperCase() + usage.slice(1)} — about ${fmt(price * frequency)} a month for ${HOUSEHOLD}`;
}
