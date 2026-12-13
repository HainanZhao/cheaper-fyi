import sourcesFile from "../../data/sources.json";
import seed from "../../data/seed.json";
import { hasDb, query } from "../db";
import { ensureScanSchema } from "../migrate";
import { checkSource, findReplacement, type CheckResult, type PrevObs, type SourceConfig } from "./check";
import { discoveryCursor, discoverProducts, loadDiscoveredSources, saveDiscoveredProduct } from "./discovery";
import { loadDbSources, refreshRecipeRegistry } from "./recipes-db";
import type { FailureKind } from "./extract";
import { downloadProductImage, productImageUrl } from "./images";

export const SOURCES = (sourcesFile as { sources: SourceConfig[] }).sources;
/** Items deliberately not scanned (no shop page publishes the price). */
export const NOT_SCANNABLE = (sourcesFile as { notScannable?: { itemId: number; reason: string }[] }).notScannable ?? [];

/** Stable id for a configured source, whether pinned by URL or found by search. */
export const sourceKey = (s: SourceConfig) => s.url ?? `search:${s.search}`;

// Failures where the product itself is the problem, so a stand-in from search makes sense.
const REPAIRABLE: FailureKind[] = ["out_of_stock", "not_found", "name_mismatch", "layout_changed", "redirected"];
// After this many failed days in a row, only retry weekly.
const PAUSE_AFTER = 7;
const PAUSED_RETRY_DAYS = 7;

type Health = { status: string; consecutive_failures: number; failing_since: Date | null; last_checked_at: Date; stand_in_url: string | null };

export type SourceOutcome = {
  itemId: number;
  sourceKey: string;
  result: CheckResult | null;
  skipped?: "paused";
  /** Pinned-page failure that led to a stand-in being used. */
  pinnedFailure?: { kind: FailureKind; error: string };
  image?: { hash: string; url: string } | { error: string };
  discovered?: boolean;
};

export class UnknownSourceItem extends Error {
  constructor() {
    super("Each item must be a configured item ID");
  }
}

export async function runScan(opts: { dry: boolean; onlyItems?: number[]; runner: string; discover?: boolean; discoveryOnly?: boolean; shard?: number; shards?: number }) {
  const db = !opts.dry && hasDb();
  if (db) {
    await ensureScanSchema();
    // Readers and API-added sources live in the database; load them once per run.
    await refreshRecipeRegistry();
  }
  const allConfigured = [...SOURCES, ...(db ? [...await loadDiscoveredSources(), ...await loadDbSources()] : [])];
  if (opts.onlyItems?.some((id) => !allConfigured.some((source) => source.itemId === id))) throw new UnknownSourceItem();
  // Split a large catalogue across parallel jobs: item ids are stable, so the slices are too.
  const shards = opts.shards ?? 1;
  const shard = opts.shard ?? 0;
  const configured = shards > 1 ? allConfigured.filter((source) => source.itemId % shards === shard) : allConfigured;
  const todo = opts.discoveryOnly ? [] : configured.filter((s) => !opts.onlyItems?.length || opts.onlyItems.includes(s.itemId));
  const shouldDiscover = opts.discover || opts.discoveryOnly;
  const knownUrls = new Set<string>();
  if (shouldDiscover) {
    for (const source of configured) if (source.url) knownUrls.add(source.url);
    for (const item of seed.items) {
      for (const observation of item.history) if ("sourceUrl" in observation && observation.sourceUrl) knownUrls.add(observation.sourceUrl);
    }
  }
  const startedAt = new Date();

  const prev = new Map<string, PrevObs>();
  const images = new Map<string, string>();
  const health = new Map<string, Health>();
  if (db) {
    const obs = await query<{ item_id: number; source_url: string; price_sgd: string; exclude_from_drops: boolean; image_hash: string | null; image_source_url: string | null }>(
      `SELECT DISTINCT ON (item_id, source_url) item_id, source_url, price_sgd, exclude_from_drops, image_hash, image_source_url
       FROM observations WHERE method IS NOT NULL ORDER BY item_id, source_url, observed_at DESC`,
    );
    for (const r of obs) {
      if (shouldDiscover && r.source_url) knownUrls.add(r.source_url);
      prev.set(`${r.item_id}|${r.source_url}`, { price: Number(r.price_sgd), excludeFromDrops: r.exclude_from_drops });
      if (r.image_hash && r.image_source_url) images.set(r.image_source_url, r.image_hash);
    }
    const hs = await query<Health & { item_id: number; source_key: string }>("SELECT * FROM source_health");
    for (const h of hs) health.set(`${h.item_id}|${h.source_key}`, h);
  }
  const prevFor = (itemId: number) => (url: string) => prev.get(`${itemId}|${url}`) ?? null;

  const outcomes: SourceOutcome[] = [];
  for (const src of todo) {
    const key = sourceKey(src);
    const h = health.get(`${src.itemId}|${key}`);
    const daysSince = h ? (startedAt.getTime() - new Date(h.last_checked_at).getTime()) / 86_400_000 : Infinity;
    if (h?.status === "paused" && daysSince < PAUSED_RETRY_DAYS && !opts.onlyItems?.length) {
      outcomes.push({ itemId: src.itemId, sourceKey: key, result: null, skipped: "paused" });
      continue;
    }

    let result: CheckResult | null = src.url ? await checkSource({ ...src, url: src.url }, prevFor(src.itemId)(src.url)) : null;
    let pinnedFailure: SourceOutcome["pinnedFailure"];
    if (src.search && (!result || (!result.ok && REPAIRABLE.includes(result.kind)))) {
      if (result && !result.ok) pinnedFailure = { kind: result.kind, error: result.error };
      const stand = await findReplacement(src, h?.stand_in_url ?? null, prevFor(src.itemId));
      if (stand) result = stand;
    }
    const outcome: SourceOutcome = { itemId: src.itemId, sourceKey: key, result, pinnedFailure };
    if (result?.ok && result.extracted.imageUrl) {
      const url = productImageUrl(result.url, result.extracted.imageUrl);
      if (!url) {
        outcome.image = { error: "Image host is not approved for this retailer" };
      } else {
        try {
          let hash = images.get(url);
          if (!hash) {
            const image = await downloadProductImage(url);
            hash = image.hash;
            if (db) {
              await query("INSERT INTO product_images (hash, content_type, data) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [hash, image.type, image.data]);
            }
            images.set(url, hash);
          }
          outcome.image = { hash, url };
        } catch (error) {
          outcome.image = { error: error instanceof Error ? error.message : String(error) };
        }
      }
    }
    outcomes.push(outcome);
    if (shouldDiscover && result?.ok) knownUrls.add(result.url);
  }

  const discovery = shouldDiscover ? await discoverProducts(knownUrls, discoveryCursor()) : { products: [], failures: [] };
  const additions: { itemId?: number; name: string; url: string; price: number }[] = [];
  for (const candidate of discovery.products) {
    const { result, image } = candidate;
    const itemId = db ? await saveDiscoveredProduct(candidate, startedAt) : undefined;
    if (db && itemId === undefined) continue;
    additions.push({ itemId, name: result.extracted.name, url: result.url, price: result.price });
    if (itemId !== undefined) outcomes.push({
      itemId, sourceKey: result.url, result: { ...result, itemId }, image: { hash: image.hash, url: image.url }, discovered: true,
    });
  }

  const summary = {
    checked: outcomes.filter((o) => !o.skipped).length,
    recorded: outcomes.filter((o) => o.result?.ok).length,
    replaced: outcomes.filter((o) => o.result?.ok && o.result.replacedFrom).length,
    failed: outcomes.filter((o) => !o.skipped && !o.result?.ok).length,
    paused: outcomes.filter((o) => o.skipped).length,
    images: outcomes.filter((o) => o.image && "hash" in o.image).length,
    imageFailures: outcomes.filter((o) => o.image && "error" in o.image).length,
    discovered: additions.length,
  };

  if (db) {
    // Register new catalogue items on existing installations before recording prices.
    const ids = new Set(todo.map((s) => s.itemId));
    const items = seed.items.filter((item) => ids.has(item.id)).map((item) => ({
      id: item.id, name: item.name, category: item.category, unit: item.unit, grp: item.group, switchable: item.switchable,
    }));
    await query(
      `INSERT INTO items (id, name, category, unit, grp, switchable)
       SELECT id, name, category, unit, grp, switchable
       FROM jsonb_to_recordset($1::jsonb) AS entry(id int, name text, category text, unit text, grp text, switchable text)
       ON CONFLICT (id) DO NOTHING`, [JSON.stringify(items)],
    );
    await persist(outcomes, health, startedAt, opts.runner, summary);
  }
  return { startedAt, summary, outcomes, additions, discoveryFailures: discovery.failures };
}

async function persist(outcomes: SourceOutcome[], health: Map<string, Health>, startedAt: Date, runner: string, s: { checked: number; recorded: number; replaced: number; failed: number }) {
  const [run] = await query<{ id: number }>(
    `INSERT INTO scan_runs (started_at, finished_at, runner, checked, recorded, replaced, failed)
     VALUES ($1, NOW(), $2, $3, $4, $5, $6) RETURNING id`,
    [startedAt.toISOString(), runner, s.checked, s.recorded, s.replaced, s.failed],
  );
  const observedAt = startedAt.toISOString();

  for (const o of outcomes) {
    if (o.skipped) continue;
    const r = o.result;
    if (r?.ok && !o.discovered) {
      const note = r.replacedFrom ? `Stand-in: pinned product unavailable${r.note ? ` · ${r.note}` : ""}` : r.note ?? null;
      const image = o.image && "hash" in o.image ? o.image : null;
      await query(
        `INSERT INTO observations (item_id,observed_at,price_sgd,retailer,source_url,exclude_from_drops,exclude_reason,method,note,regular_price_sgd,image_hash,image_source_url)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT (item_id,observed_at,price_sgd) DO NOTHING`,
        [r.itemId, observedAt, r.price, r.retailer, r.url, r.excludeFromDrops, r.excludeReason ?? null, r.extracted.method, note, r.regularPrice ?? null, image?.hash ?? null, image?.url ?? null],
      );
    }
    const kind = r && !r.ok ? r.kind : o.pinnedFailure?.kind ?? (r ? null : "no_result");
    const error = r && !r.ok ? r.error : o.pinnedFailure?.error ?? (r ? null : "No pinned page and search found nothing");
    await query(
      `INSERT INTO scan_results (run_id,item_id,source_key,used_url,ok,replaced,price_sgd,kind,error) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [run.id, o.itemId, o.sourceKey, r?.url ?? null, !!r?.ok, !!(r?.ok && r.replacedFrom), r?.ok ? r.price : null, kind, error],
    );

    const prevH = health.get(`${o.itemId}|${o.sourceKey}`);
    const pinnedOk = !!r?.ok && !r.replacedFrom;
    const failures = pinnedOk ? 0 : (prevH?.consecutive_failures ?? 0) + 1;
    const status = pinnedOk ? "ok" : r?.ok ? "replaced" : failures >= PAUSE_AFTER ? "paused" : "failing";
    await query(
      `INSERT INTO source_health (item_id, source_key, status, last_checked_at, last_success_at, failing_since, consecutive_failures, last_kind, last_error, stand_in_url)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (item_id, source_key) DO UPDATE SET
         status=EXCLUDED.status, last_checked_at=EXCLUDED.last_checked_at,
         last_success_at=COALESCE(EXCLUDED.last_success_at, source_health.last_success_at),
         failing_since=EXCLUDED.failing_since, consecutive_failures=EXCLUDED.consecutive_failures,
         last_kind=EXCLUDED.last_kind, last_error=EXCLUDED.last_error, stand_in_url=EXCLUDED.stand_in_url`,
      [
        o.itemId, o.sourceKey, status, observedAt,
        r?.ok ? observedAt : null,
        pinnedOk ? null : prevH?.failing_since ? new Date(prevH.failing_since).toISOString() : observedAt,
        failures,
        pinnedOk ? null : kind,
        pinnedOk ? null : error,
        r?.ok && r.replacedFrom ? r.url : null,
      ],
    );
  }
}
