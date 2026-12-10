import { getItems } from "../data";
import { hasDb, query } from "../db";
import { loadDiscoveredSources } from "./discovery";
import { NOT_SCANNABLE, SOURCES, sourceKey } from "./run";

// What a reviewer (human or agent) should do for each failure kind. Fixes happen in data/sources.json.
const HINTS: Record<string, string> = {
  out_of_stock: "Product is out of stock. If a stand-in was used and looks right, pin it as the new `url`; otherwise wait a few days or pick another product of the same size from the shop's own site.",
  not_found: "Product page is gone. Find the same product (or the closest same-size one) on the shop's own site and replace `url`.",
  name_mismatch: "The page now shows a different product. Check the page; pin the correct product's page or adjust `match` words if the shop only renamed it.",
  layout_changed: "The shop changed its page data and the reader may be wrong. Inspect the page and update lib/pricing/extract.ts; do not just swap the URL.",
  needs_variant: "Page sells several models. Set `variant` to the id of the model being tracked (the error lists the choices).",
  blocked: "The shop refused the request. Retry later; if it persists, remove this source. Do not try to get around the block.",
  redirected: "Page now redirects off the shop's site. Find the product's current page on the shop's own domain.",
  not_official: "The URL isn't on the retailer's own domain. Replace it with the product page on the shop's site (see lib/sources.ts for allowed domains).",
  wrong_currency: "Price isn't in SGD. Use the shop's Singapore site.",
  http_error: "Shop returned a server error. Usually temporary; act only if it repeats for several days.",
  network: "Request failed (timeout or connection). Usually temporary; act only if it repeats.",
  extract_failed: "No readable product data on the page. Check whether the shop needs a dedicated reader in lib/pricing/extract.ts.",
  no_result: "No pinned page and search found no match. Add a `url`, or improve `search` / `match`.",
  no_source: "No source configured for this item. Add an entry to data/sources.json: a `url` on an official shop site (or a `search` query for FairPrice) plus `match` words. If no shop publishes this price online, add it to `notScannable` with a reason instead.",
};

export type Issue = {
  itemId: number;
  itemName: string;
  unit: string;
  sourceKey: string | null;
  retailer: string | null;
  status: "failing" | "replaced" | "paused" | "no_source";
  kind: string;
  error: string | null;
  failingSince: string | null;
  consecutiveFailures: number;
  lastSuccessAt: string | null;
  standInUrl: string | null;
  hint: string;
};

type HealthRow = {
  item_id: number; source_key: string; status: Issue["status"]; failing_since: Date | null;
  consecutive_failures: number; last_kind: string | null; last_error: string | null; last_success_at: Date | null; stand_in_url: string | null;
};

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

/** Open problems for the daily review: unhealthy configured sources plus items with no source. */
export async function listIssues(): Promise<Issue[]> {
  const db = hasDb();
  const items = new Map(getItems().map((i) => [i.id, i]));
  const sources = [...SOURCES, ...(db ? await loadDiscoveredSources() : [])];
  const configured = new Map(sources.map((s) => [`${s.itemId}|${sourceKey(s)}`, s]));
  const issues: Issue[] = [];

  if (db) {
    const rows = await query<HealthRow>("SELECT * FROM source_health WHERE status <> 'ok' ORDER BY consecutive_failures DESC");
    for (const h of rows) {
      const src = configured.get(`${h.item_id}|${h.source_key}`);
      if (!src) continue; // source was replaced in config since; nothing left to fix
      const item = items.get(h.item_id);
      const kind = h.last_kind ?? "unknown";
      issues.push({
        itemId: h.item_id, itemName: item?.name ?? src.match[0] ?? `#${h.item_id}`, unit: item?.unit ?? "each",
        sourceKey: h.source_key, retailer: src.retailer, status: h.status, kind, error: h.last_error,
        failingSince: iso(h.failing_since), consecutiveFailures: h.consecutive_failures,
        lastSuccessAt: iso(h.last_success_at), standInUrl: h.stand_in_url, hint: HINTS[kind] ?? "Inspect the page and the error.",
      });
    }
  }

  const covered = new Set([...sources.map((s) => s.itemId), ...NOT_SCANNABLE.map((n) => n.itemId)]);
  for (const item of items.values()) {
    // Fixed-price bills (S&CC, insurance…) have no shop to scan; skip them.
    if (covered.has(item.id) || item.switchable === "fixed") continue;
    issues.push({
      itemId: item.id, itemName: item.name, unit: item.unit, sourceKey: null, retailer: null, status: "no_source",
      kind: "no_source", error: null, failingSince: null, consecutiveFailures: 0, lastSuccessAt: null, standInUrl: null, hint: HINTS.no_source,
    });
  }
  return issues;
}
