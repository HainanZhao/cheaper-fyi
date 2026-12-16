import { catalogPhoto } from "./catalog-photos";
import { daysSinceLatest, fmt, latestValid, type Drop, type Item } from "./data";
import type { SearchHit } from "./search";
import { detailUsage } from "./usage";

export function itemPreview(item: Item, drop?: Drop | null) {
  const latest = latestValid(item);
  if (!latest) return;
  const photo = catalogPhoto(item, latest);
  return {
    price: fmt(latest.price), retailer: latest.retailer, observedAt: latest.observedAt,
    age: daysSinceLatest(item) ?? 0, usage: detailUsage(item.id, item.unit, latest.price),
    high: drop?.high,
    saving: drop && drop.pct >= 1 ? formatSaving(drop.pct, drop.saving) : undefined,
    fixed: item.switchable === "fixed", variant: photo?.variant, tone: photo?.tone,
  };
}

export function searchPreview(hit: SearchHit) {
  const age = hit.observedAt ? Math.max(0, Math.floor((Date.now() - Date.parse(hit.observedAt)) / 86_400_000)) : 0;
  return {
    retailer: hit.retailer, price: hit.price !== null ? fmt(hit.price) : undefined,
    observedAt: hit.observedAt, age, usage: detailUsage(hit.id, hit.unit, hit.price),
  };
}

export function formatSaving(pct: number, saving: number) {
  return `↓ ${pct.toFixed(0)}% · ${fmt(saving)} below the adjusted 30-day high`;
}
