/**
 * Daily price scan, run by .github/workflows/scan.yml (or `npm run scan` locally).
 * Writes observations, scan_runs, scan_results and source_health to Postgres.
 * `npm run scan -- --dry` checks pages without writing.
 */
import { hasDb, query } from "../lib/db";
import { runScan } from "../lib/pricing/run";

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry");
  const discoveryOnly = args.includes("--discover");
  const shardArg = args.find((arg) => arg.startsWith("--shard="));
  const [shard, shards] = shardArg ? shardArg.slice("--shard=".length).split("/").map(Number) : [0, 1];
  const onlyItems = args.filter((arg) => arg.startsWith("--item=")).map((arg) => Number(arg.slice(7)));
  if (args.some((arg) => arg !== "--dry" && arg !== "--discover" && !/^--item=[1-9]\d*$/.test(arg) && !/^--shard=\d+\/\d+$/.test(arg)) ||
      onlyItems.some((id) => !Number.isSafeInteger(id)) || (discoveryOnly && onlyItems.length) ||
      !Number.isSafeInteger(shard) || !Number.isSafeInteger(shards) || shards < 1 || shard < 0 || shard >= shards) {
    console.error("Usage: npm run scan -- [--dry] [--discover | --item=ID ...]");
    process.exit(1);
  }
  if (!dry && !hasDb()) {
    console.error("DATABASE_URL is not set — nothing would be saved. Use --dry to test.");
    process.exit(1);
  }
  const { summary, outcomes, additions, discoveryFailures } = await runScan({
    dry, onlyItems, discover: onlyItems.length === 0 && shard === 0, discoveryOnly,
    shard, shards,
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
  await warmPages(site);
  return true;
}

// Rebuild pages now so visitors don't wait on a cold render after the cache is cleared.
async function warmPages(site: string) {
  const ids = await query<{ id: number }>("SELECT id FROM items ORDER BY id").catch(() => []);
  const paths = ["/", ...ids.map(({ id }) => `/item/${id}`)];
  const get = (path: string) => fetch(new URL(path, site), { signal: AbortSignal.timeout(30_000) }).catch(() => null);
  const photos = new Set<string>();
  let ok = 0;
  for (let i = 0; i < paths.length; i += 6) {
    await Promise.all(paths.slice(i, i + 6).map(async (path) => {
      const res = await get(path);
      if (!res?.ok) return;
      ok++;
      for (const [, url] of (await res.text()).matchAll(/\/_next\/image\?url=([^&"]+)/g)) photos.add(url);
    }));
  }
  // Resizing a photo takes seconds when cold. On 2x/3x phones: 64/96 previews, 640/828 list photos, 750/1080 item-page copies.
  const photoUrls = [...photos].flatMap((url) => [64, 96, 640, 750, 828, 1080].map((w) => `/_next/image?url=${url}&w=${w}&q=75`));
  let photosOk = 0;
  for (let i = 0; i < photoUrls.length; i += 6) {
    const results = await Promise.all(photoUrls.slice(i, i + 6).map(async (path) => Boolean((await get(path))?.ok)));
    photosOk += results.filter(Boolean).length;
  }
  console.log(`Warmed ${ok}/${paths.length} pages and ${photosOk}/${photoUrls.length} photo sizes.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
