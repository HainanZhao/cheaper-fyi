import { NextResponse } from "next/server";
import seed from "../../../data/seed.json";
import { hasDb, query } from "../../../lib/db";
import { refreshSite } from "../../../lib/revalidate";
import { ensureSubscriberSchema } from "../../../lib/subscribers";
import { ensureScanSchema } from "../../../lib/migrate";

/**
 * POST /api/seed — loads the bundled catalogue and observation snapshot
 * into Postgres. Requires DATABASE_URL and SEED_SECRET (set both as
 * Vercel env vars, header x-seed-secret). Safe to re-run with existing observations.
 */
export async function POST(req: Request) {
  if (!hasDb()) {
    return NextResponse.json({ ok: false, error: "DATABASE_URL is not set" }, { status: 501 });
  }
  const secret = process.env.SEED_SECRET;
  if (!secret || req.headers.get("x-seed-secret") !== secret) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  await query(`
    CREATE TABLE IF NOT EXISTS items (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL,
      unit TEXT NOT NULL, grp TEXT NOT NULL CHECK (grp IN ('core','durables','optional')),
      switchable TEXT NOT NULL CHECK (switchable IN ('switchable','fixed')));
    CREATE TABLE IF NOT EXISTS observations (
      id SERIAL PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items(id),
      observed_at TIMESTAMPTZ NOT NULL, price_sgd NUMERIC(10,2) NOT NULL,
      retailer TEXT, source_url TEXT, exclude_from_drops BOOLEAN NOT NULL DEFAULT FALSE,
      exclude_reason TEXT, UNIQUE(item_id, observed_at, price_sgd));
    CREATE INDEX IF NOT EXISTS idx_obs_item_time ON observations(item_id, observed_at DESC);
    ALTER TABLE observations ADD COLUMN IF NOT EXISTS method TEXT;
    ALTER TABLE observations ADD COLUMN IF NOT EXISTS note TEXT;`);
  // Scan pipeline tables (scan_runs / scan_results / source_health) —
  // same definition as lib/migrate.ts ensureScanSchema().
  await ensureScanSchema();
  await ensureSubscriberSchema();
  for (const item of seed.items as Array<Record<string, unknown>>) {
    await query(
      `INSERT INTO items (id,name,category,unit,grp,switchable) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, category=EXCLUDED.category, unit=EXCLUDED.unit, grp=EXCLUDED.grp, switchable=EXCLUDED.switchable`,
      [item.id, item.name, item.category, item.unit, item.group, item.switchable],
    );
    const latest = (item.latest as Record<string, unknown> | undefined) ?? {};
    for (const h of item.history as Array<Record<string, unknown>>) {
      const isLatest = h.observedAt === latest.observedAt;
      await query(
        `INSERT INTO observations (item_id,observed_at,price_sgd,retailer,source_url,exclude_from_drops,exclude_reason,method,note,regular_price_sgd)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (item_id,observed_at,price_sgd) DO UPDATE SET regular_price_sgd=EXCLUDED.regular_price_sgd
         WHERE observations.regular_price_sgd IS NULL AND EXCLUDED.regular_price_sgd IS NOT NULL
           AND observations.source_url=EXCLUDED.source_url`,
        [
          item.id,
          h.observedAt,
          h.price,
          h.retailer ?? (isLatest ? latest.retailer ?? null : null),
          h.sourceUrl ?? (isLatest ? latest.sourceUrl ?? null : null),
          Boolean(h.excludeFromDrops),
          h.excludeReason ?? null,
          h.method ?? null,
          h.note ?? null,
          h.regularPrice ?? null,
        ],
      );
    }
  }
  const items = await query<{ n: string }>("SELECT COUNT(*)::text AS n FROM items");
  const obs = await query<{ n: string }>("SELECT COUNT(*)::text AS n FROM observations");
  await refreshSite({ full: true });
  return NextResponse.json({
    ok: true,
    items: Number(items[0].n),
    observations: Number(obs[0].n),
    source: (seed as { source: string }).source,
  });
}
