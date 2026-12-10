import { NextResponse } from "next/server";
import { hasDb } from "../../../lib/db";
import { runScan } from "../../../lib/pricing/run";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Runs the price scan (lib/pricing/run.ts) on demand. The daily scan runs from
 * GitHub Actions (.github/workflows/scan.yml); this endpoint is for manual and
 * dry runs. ?dry=1 checks pages without writing (works without a database);
 * ?item=34 limits the run to one item. Auth: `Authorization: Bearer $CRON_SECRET`.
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

  const { startedAt, summary, outcomes } = await runScan({ dry, onlyItem, runner: "api" });
  return NextResponse.json({
    ok: true,
    dryRun: dry,
    startedAt,
    ...summary,
    results: outcomes.map(({ itemId, sourceKey, result: r, skipped, pinnedFailure }) =>
      skipped
        ? { itemId, sourceKey, skipped }
        : r?.ok
          ? { itemId, ok: true, price: r.price, regularPrice: r.regularPrice, product: r.extracted.name, url: r.url, standInFor: r.replacedFrom, pinnedFailure, promo: r.extracted.promo, held: r.excludeReason }
          : { itemId, ok: false, sourceKey, kind: r?.kind ?? "no_result", error: r?.error ?? "Nothing found" },
    ),
  });
}

export const POST = GET;
