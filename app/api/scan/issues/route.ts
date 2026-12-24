import { NextResponse } from "next/server";
import { hasDb, query } from "../../../../lib/db";
import { ensureScanSchema } from "../../../../lib/migrate";
import { listIssues } from "../../../../lib/pricing/issues";
import { ensureSubscriberSchema } from "../../../../lib/subscribers";

export const dynamic = "force-dynamic";

/**
 * Daily review inbox for the maintenance agent: every unhealthy price source and
 * every item with no source, each with a fix hint. Fixes are made by editing
 * data/sources.json (or the readers in lib/pricing/extract.ts) and pushing.
 * Auth: `Authorization: Bearer $SCAN_REVIEW_TOKEN`.
 */
export async function GET(req: Request) {
  const token = process.env.SCAN_REVIEW_TOKEN;
  if (!token) return NextResponse.json({ ok: false, error: "SCAN_REVIEW_TOKEN is not set" }, { status: 501 });
  if (req.headers.get("authorization") !== `Bearer ${token}`) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  // The scan tables are created by runScan() / ensureScanSchema(); this
  // route must not assume a scan has ever run, or it 500s with
  // `relation "source_health" does not exist` on a fresh database.
  if (hasDb()) await ensureScanSchema();

  const issues = await listIssues();
  let subscribers: Record<string, number> | null = null;
  if (hasDb()) {
    await ensureSubscriberSchema();
    const [row] = await query<{ total: string; confirmed: string; active: string; unsubscribed: string }>(
      `SELECT count(*) AS total,
              count(*) FILTER (WHERE confirmed_at IS NOT NULL) AS confirmed,
              count(*) FILTER (WHERE status = 'subscribed' AND confirmed_at IS NOT NULL) AS active,
              count(*) FILTER (WHERE status = 'unsubscribed') AS unsubscribed
         FROM subscribers`,
    );
    subscribers = {
      total: Number(row.total), confirmed: Number(row.confirmed), active: Number(row.active), unsubscribed: Number(row.unsubscribed),
    };
  }
  const lastRun = hasDb()
    ? (await query("SELECT id, started_at, finished_at, runner, checked, recorded, replaced, failed FROM scan_runs ORDER BY id DESC LIMIT 1"))[0] ?? null
    : null;

  return NextResponse.json({
    ok: true,
    lastRun,
    // A missing or old run is itself the most important issue.
    scanOverdue: !lastRun || Date.now() - new Date((lastRun as { started_at: string }).started_at).getTime() > 36 * 3600_000,
    howToFix: "Edit data/sources.json (one entry per item: retailer, url and/or search, match words, optional scale/variant) and push to main. The next scan picks it up.",
    counts: issues.reduce<Record<string, number>>((m, i) => ((m[i.status] = (m[i.status] ?? 0) + 1), m), {}),
    subscribers,
    issues,
  });
}
