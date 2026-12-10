import { NextResponse } from "next/server";
import sourcesFile from "../../../data/sources.json";
import { hasDb, query } from "../../../lib/db";
import { checkAll, type PrevObs, type SourceConfig } from "../../../lib/pricing/check";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const sources = (sourcesFile as { sources: SourceConfig[] }).sources;

/**
 * Daily refresh (Vercel Cron, 00:30 UTC / 08:30 SGT). Reads only the pinned
 * official product pages in data/sources.json — no search results, blogs or
 * aggregators — and records one observation per page that passes the checks
 * in lib/pricing/check.ts. Failures are reported, never guessed around.
 *
 * ?dry=1 checks the pages and returns what would be recorded without writing
 * (works without a database). ?item=34 limits the run to one item.
 * Auth: `Authorization: Bearer $CRON_SECRET` (Vercel Cron sends this).
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const dry = url.searchParams.has("dry");
  const onlyItem = Number(url.searchParams.get("item")) || null;

  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  // Without a secret only local dry runs are allowed, so nobody can make the server crawl shops.
  if (!secret && (!dry || process.env.VERCEL)) {
    return NextResponse.json({ ok: false, error: "CRON_SECRET is not set" }, { status: 501 });
  }
  if (!dry && !hasDb()) {
    return NextResponse.json({ ok: false, error: "DATABASE_URL is not set — use ?dry=1 to test" }, { status: 501 });
  }

  const todo = sources.filter((s) => !onlyItem || s.itemId === onlyItem);
  const prev = new Map<string, PrevObs>();
  if (hasDb()) {
    const rows = await query<{ item_id: number; source_url: string; price_sgd: string; exclude_from_drops: boolean }>(
      `SELECT DISTINCT ON (item_id, source_url) item_id, source_url, price_sgd, exclude_from_drops
       FROM observations WHERE method IS NOT NULL ORDER BY item_id, source_url, observed_at DESC`,
    );
    for (const r of rows) prev.set(`${r.item_id}|${r.source_url}`, { price: Number(r.price_sgd), excludeFromDrops: r.exclude_from_drops });
  }

  const results = await checkAll(todo, (itemId, u) => prev.get(`${itemId}|${u}`) ?? null);
  const observedAt = new Date().toISOString();

  if (!dry) {
    for (const r of results) {
      if (!r.ok) continue;
      await query(
        `INSERT INTO observations (item_id,observed_at,price_sgd,retailer,source_url,exclude_from_drops,exclude_reason,method,note)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (item_id,observed_at,price_sgd) DO NOTHING`,
        [r.itemId, observedAt, r.price, r.retailer, r.url, r.excludeFromDrops, r.excludeReason ?? null, r.extracted.method, r.note ?? null],
      );
    }
  }

  const recorded = results.filter((r) => r.ok).length;
  return NextResponse.json({
    ok: true,
    dryRun: dry,
    observedAt,
    checked: results.length,
    recorded,
    failed: results.length - recorded,
    results: results.map((r) =>
      r.ok
        ? { itemId: r.itemId, ok: true, price: r.price, regularPrice: r.regularPrice, product: r.extracted.name, promo: r.extracted.promo, held: r.excludeReason }
        : { itemId: r.itemId, ok: false, url: r.url, error: r.error },
    ),
  });
}

export const POST = GET;
