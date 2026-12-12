/**
 * Tells the scan workflow whether today's Singapore-date scan already recorded prices.
 *
 * The schedule has two slots: 01:00 SGT and 04:00 SGT. The later slot is a retry for
 * when GitHub drops or delays the first tick. This guard lets the retry skip a second
 * full scan once the day is covered. If the database cannot be checked we fail open and
 * run the scan, because a duplicate scan is cheaper than a missing day of prices.
 *
 * Writes `should_run=true|false` to $GITHUB_OUTPUT when set.
 */
import { appendFileSync } from "node:fs";
import { hasDb, query } from "../lib/db";

const singaporeDate = new Intl.DateTimeFormat("sv-SE", {
  dateStyle: "short",
  timeZone: "Asia/Singapore",
});

async function main() {
  const date = singaporeDate.format(new Date());
  let shouldRun = true;
  let reason = "no scan recorded prices today";

  if (!hasDb()) {
    reason = "DATABASE_URL is not set — running the scan anyway";
  } else {
    try {
      const [row] = await query<{ id: number; recorded: number }>(
        `SELECT id, recorded FROM scan_runs
          WHERE finished_at IS NOT NULL
            AND recorded > 0
            AND (started_at AT TIME ZONE 'Asia/Singapore')::date = $1::date
          ORDER BY id DESC
          LIMIT 1`,
        [date],
      );
      if (row) {
        shouldRun = false;
        reason = `scan run #${row.id} already recorded ${row.recorded} prices on ${date}`;
      }
    } catch (error) {
      reason = `database check failed (${(error as Error).message}) — running the scan anyway`;
    }
  }

  console.log(`should_run=${shouldRun} (${reason})`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `should_run=${shouldRun}\n`);
  }
}

main().catch((error) => {
  // A guard that breaks the workflow would be worse than a redundant scan.
  console.error(`guard failed (${error instanceof Error ? error.message : String(error)}) — running the scan anyway`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, "should_run=true\n");
  }
});
