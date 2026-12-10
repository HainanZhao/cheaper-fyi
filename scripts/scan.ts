/**
 * Daily price scan, run by .github/workflows/scan.yml (or `npm run scan` locally).
 * Writes observations, scan_runs, scan_results and source_health to Postgres.
 * `npm run scan -- --dry` checks pages without writing.
 */
import { hasDb } from "../lib/db";
import { runScan } from "../lib/pricing/run";

async function main() {
  const dry = process.argv.includes("--dry");
  if (!dry && !hasDb()) {
    console.error("DATABASE_URL is not set — nothing would be saved. Use --dry to test.");
    process.exit(1);
  }
  const { summary, outcomes } = await runScan({ dry, runner: process.env.GITHUB_ACTIONS ? "github-actions" : "local" });
  for (const o of outcomes) {
    const r = o.result;
    const line = o.skipped
      ? `paused  (retried weekly)`
      : r?.ok
        ? `ok      S$${r.price.toFixed(2)}${r.replacedFrom ? `  stand-in: ${r.url}` : ""}${r.excludeReason ? "  [held]" : ""}`
        : `FAILED  ${r?.kind ?? "no_result"}: ${r?.error ?? "nothing found"}`;
    console.log(`#${String(o.itemId).padEnd(3)} ${line}`);
  }
  console.log(`\n${dry ? "[dry run] " : ""}checked ${summary.checked}, recorded ${summary.recorded} (${summary.replaced} stand-ins), failed ${summary.failed}, paused ${summary.paused}`);
  // Individual failures are data for the review agent; only a total wipe-out fails the job.
  if (summary.checked > 0 && summary.recorded === 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
