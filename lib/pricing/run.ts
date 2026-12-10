import sourcesFile from "../../data/sources.json";
import { hasDb, query } from "../db";
import { ensureScanSchema } from "../migrate";
import { checkSource, findReplacement, type CheckResult, type PrevObs, type SourceConfig } from "./check";
import type { FailureKind } from "./extract";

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
};

export async function runScan(opts: { dry: boolean; onlyItem?: number | null; runner: string }) {
  const db = hasDb();
  if (db) await ensureScanSchema();
  const todo = SOURCES.filter((s) => !opts.onlyItem || s.itemId === opts.onlyItem);
  const startedAt = new Date();

  const prev = new Map<string, PrevObs>();
  const health = new Map<string, Health>();
  if (db) {
    const obs = await query<{ item_id: number; source_url: string; price_sgd: string; exclude_from_drops: boolean }>(
      `SELECT DISTINCT ON (item_id, source_url) item_id, source_url, price_sgd, exclude_from_drops
       FROM observations WHERE method IS NOT NULL ORDER BY item_id, source_url, observed_at DESC`,
    );
    for (const r of obs) prev.set(`${r.item_id}|${r.source_url}`, { price: Number(r.price_sgd), excludeFromDrops: r.exclude_from_drops });
    const hs = await query<Health & { item_id: number; source_key: string }>("SELECT * FROM source_health");
    for (const h of hs) health.set(`${h.item_id}|${h.source_key}`, h);
  }
  const prevFor = (itemId: number) => (url: string) => prev.get(`${itemId}|${url}`) ?? null;

  const outcomes: SourceOutcome[] = [];
  for (const src of todo) {
    const key = sourceKey(src);
    const h = health.get(`${src.itemId}|${key}`);
    const daysSince = h ? (startedAt.getTime() - new Date(h.last_checked_at).getTime()) / 86_400_000 : Infinity;
    if (h?.status === "paused" && daysSince < PAUSED_RETRY_DAYS && !opts.onlyItem) {
      outcomes.push({ itemId: src.itemId, sourceKey: key, result: null, skipped: "paused" });
      continue;
    }

    let result: CheckResult | null = src.url ? await checkSource({ ...src, url: src.url }, prevFor(src.itemId)(src.url)) : null;
    let pinnedFailure: SourceOutcome["pinnedFailure"];
    if (!result || (!result.ok && REPAIRABLE.includes(result.kind))) {
      if (result && !result.ok) pinnedFailure = { kind: result.kind, error: result.error };
      const stand = await findReplacement(src, h?.stand_in_url ?? null, prevFor(src.itemId));
      if (stand) result = stand;
    }
    outcomes.push({ itemId: src.itemId, sourceKey: key, result, pinnedFailure });
  }

  const summary = {
    checked: outcomes.filter((o) => !o.skipped).length,
    recorded: outcomes.filter((o) => o.result?.ok).length,
    replaced: outcomes.filter((o) => o.result?.ok && o.result.replacedFrom).length,
    failed: outcomes.filter((o) => !o.skipped && !o.result?.ok).length,
    paused: outcomes.filter((o) => o.skipped).length,
  };

  if (db && !opts.dry) await persist(outcomes, health, startedAt, opts.runner, summary);
  return { startedAt, summary, outcomes };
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
    if (r?.ok) {
      const note = r.replacedFrom ? `Stand-in: pinned product unavailable${r.note ? ` · ${r.note}` : ""}` : r.note ?? null;
      await query(
        `INSERT INTO observations (item_id,observed_at,price_sgd,retailer,source_url,exclude_from_drops,exclude_reason,method,note)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (item_id,observed_at,price_sgd) DO NOTHING`,
        [r.itemId, observedAt, r.price, r.retailer, r.url, r.excludeFromDrops, r.excludeReason ?? null, r.extracted.method, note],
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
