/**
 * Daily price scan, run by .github/workflows/scan.yml (or `npm run scan` locally).
 * Writes observations, scan_runs, scan_results and source_health to Postgres.
 * `npm run scan -- --dry` checks pages without writing.
 */
import { hasDb } from "../lib/db";
import { runScan } from "../lib/pricing/run";

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry");
  const discoveryOnly = args.includes("--discover");
  const onlyItems = args.filter((arg) => arg.startsWith("--item=")).map((arg) => Number(arg.slice(7)));
  if (args.some((arg) => arg !== "--dry" && arg !== "--discover" && !/^--item=[1-9]\d*$/.test(arg)) ||
      onlyItems.some((id) => !Number.isSafeInteger(id)) || (discoveryOnly && onlyItems.length)) {
    console.error("Usage: npm run scan -- [--dry] [--discover | --item=ID ...]");
    process.exit(1);
  }
  if (!dry && !hasDb()) {
    console.error("DATABASE_URL is not set — nothing would be saved. Use --dry to test.");
    process.exit(1);
  }
  const { summary, outcomes, additions, discoveryFailures } = await runScan({
    dry, onlyItems, discover: onlyItems.length === 0, discoveryOnly,
    runner: process.env.GITHUB_ACTIONS ? "github-actions" : "local",
  });
  for (const o of outcomes) {
    const r = o.result;
    const line = o.skipped
      ? `paused  (retried weekly)`
      : r?.ok
        ? `ok      S$${r.price.toFixed(2)}${r.replacedFrom ? `  stand-in: ${r.url}` : ""}${r.excludeReason ? "  [held]" : ""}`
        : `FAILED  ${r?.kind ?? "no_result"}: ${r?.error ?? "nothing found"}`;
    const image = o.image && ("hash" in o.image ? "  [image]" : `  [image failed: ${o.image.error}]`);
    console.log(`#${String(o.itemId).padEnd(3)} ${line}${image ?? ""}`);
  }
  console.log(`\n${dry ? "[dry run] " : ""}checked ${summary.checked}, recorded ${summary.recorded} (${summary.replaced} stand-ins), failed ${summary.failed}, paused ${summary.paused}`);
  console.log(`Images ${dry ? "verified" : "linked"}: ${summary.images}, failed: ${summary.imageFailures}`);
  if (!onlyItems.length) console.log(`New products ${dry ? "verified" : "added"}: ${summary.discovered}`);
  for (const { itemId, name, url, price } of additions) {
    console.log(`${itemId ? `#${itemId}` : "Candidate"} S$${price.toFixed(2)} — ${name} — ${url}`);
  }
  for (const { search, error } of discoveryFailures) console.warn(`Discovery (${search}): ${error}`);
  // Individual failures are data for the review agent; only a total wipe-out fails the job.
  if (summary.checked > 0 && summary.recorded === 0) process.exit(1);
  if (!dry && (summary.recorded > 0 || summary.discovered > 0) && !(await refreshSite())) process.exit(1);
}

// The site caches pages until told the data changed; without this it shows yesterday's prices.
async function refreshSite(): Promise<boolean> {
  const site = process.env.SITE_URL, secret = process.env.REVALIDATE_SECRET;
  if (!site || !secret) {
    console.log("SITE_URL / REVALIDATE_SECRET not set — skipped refreshing the site's cache.");
    return !process.env.GITHUB_ACTIONS;
  }
  const res = await fetch(new URL("/api/revalidate", site), { method: "POST", headers: { authorization: `Bearer ${secret}` } }).catch((e) => e as Error);
  if (res instanceof Error || !res.ok) {
    console.error(`Couldn't refresh the site's cache: ${res instanceof Error ? res.message : `HTTP ${res.status}`}`);
    return false;
  }
  console.log("Site cache refreshed.");
  return true;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
