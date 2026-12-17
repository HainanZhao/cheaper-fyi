import { NextResponse } from "next/server";
import { hasDb } from "../../../lib/db";
import { runScan, UnknownSourceItem } from "../../../lib/pricing/run";
import { refreshSite } from "../../../lib/revalidate";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Runs the price scan (lib/pricing/run.ts) on demand. The daily scan runs from
 * GitHub Actions (.github/workflows/scan.yml); this endpoint is for manual and
 * dry runs. ?dry=1 checks pages without writing (works without a database);
 * ?item=34 limits the run to an item (repeat for more). Auth: `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const dry = url.searchParams.has("dry");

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

  const selected = url.searchParams.getAll("item");
  const onlyItems = selected.map(Number);
  if (selected.some((id) => !/^[1-9]\d*$/.test(id)) ||
      onlyItems.some((id) => !Number.isSafeInteger(id))) {
    return NextResponse.json({ ok: false, error: "Each item must be a configured item ID" }, { status: 400 });
  }

  const scan = await runScan({ dry, onlyItems, runner: "api" }).catch((error) => {
    if (error instanceof UnknownSourceItem) return null;
    throw error;
  });
  if (!scan) return NextResponse.json({ ok: false, error: "Each item must be a configured item ID" }, { status: 400 });
  const { startedAt, summary, outcomes } = scan;
  if (!dry && (summary.recorded > 0 || summary.discovered > 0)) await refreshSite();
  return NextResponse.json({
    ok: true,
    dryRun: dry,
    startedAt,
    ...summary,
    results: outcomes.map(({ itemId, sourceKey, result: r, skipped, pinnedFailure, image }) =>
      skipped
        ? { itemId, sourceKey, skipped }
        : r?.ok
          ? { itemId, ok: true, price: r.price, regularPrice: r.regularPrice, product: r.extracted.name, url: r.url, standInFor: r.replacedFrom, pinnedFailure, promo: r.extracted.promo, held: r.excludeReason, image }
          : { itemId, ok: false, sourceKey, kind: r?.kind ?? "no_result", error: r?.error ?? "Nothing found" },
    ),
  });
}

export const POST = GET;
