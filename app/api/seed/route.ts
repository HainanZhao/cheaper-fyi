import { NextResponse } from "next/server";
import seed from "../../../data/seed.json";
import { hasDb, query } from "../../../lib/db";
import { ensureScanSchema } from "../../../lib/migrate";

/**
 * POST /api/seed — loads data/seed.json (50 items, 107 observations)
 * into Postgres. Requires DATABASE_URL and SEED_SECRET (set both as
 * Vercel env vars, header x-seed-secret). Safe to re-run: inserts are
 * ON CONFLICT DO NOTHING. db/schema.sql is the same statements for psql.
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
    CREATE TABLE IF NOT EXISTS subscribers (
      id SERIAL PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      status TEXT NOT NULL DEFAULT 'subscribed' CHECK (status IN ('subscribed','unsubscribed')),
      source TEXT NOT NULL DEFAULT 'homepage'
    );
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
        `INSERT INTO observations (item_id,observed_at,price_sgd,retailer,source_url,exclude_from_drops,exclude_reason)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (item_id,observed_at,price_sgd) DO NOTHING`,
        [
          item.id,
          h.observedAt,
          h.price,
          isLatest ? latest.retailer ?? null : null,
          isLatest ? latest.sourceUrl ?? null : null,
          Boolean(h.excludeFromDrops),
          h.excludeReason ?? null,
        ],
      );
    }
  }
  const items = await query<{ n: string }>("SELECT COUNT(*)::text AS n FROM items");
  const obs = await query<{ n: string }>("SELECT COUNT(*)::text AS n FROM observations");
  return NextResponse.json({
    ok: true,
    items: Number(items[0].n),
    observations: Number(obs[0].n),
    source: (seed as { source: string }).source,
  });
}
