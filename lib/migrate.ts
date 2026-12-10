import { query } from "./db";

/** Idempotent schema setup for the scan pipeline; safe to run before every scan. */
export async function ensureScanSchema() {
  await query(`
    ALTER TABLE observations ADD COLUMN IF NOT EXISTS method TEXT;
    ALTER TABLE observations ADD COLUMN IF NOT EXISTS note TEXT;

    CREATE TABLE IF NOT EXISTS scan_runs (
      id SERIAL PRIMARY KEY,
      started_at TIMESTAMPTZ NOT NULL,
      finished_at TIMESTAMPTZ,
      runner TEXT NOT NULL,
      checked INTEGER NOT NULL DEFAULT 0,
      recorded INTEGER NOT NULL DEFAULT 0,
      replaced INTEGER NOT NULL DEFAULT 0,
      failed INTEGER NOT NULL DEFAULT 0
    );

    -- One row per configured source per run: the full audit trail.
    CREATE TABLE IF NOT EXISTS scan_results (
      id SERIAL PRIMARY KEY,
      run_id INTEGER NOT NULL REFERENCES scan_runs(id),
      item_id INTEGER NOT NULL,
      source_key TEXT NOT NULL,
      used_url TEXT,
      ok BOOLEAN NOT NULL,
      replaced BOOLEAN NOT NULL DEFAULT FALSE,
      price_sgd NUMERIC(10,2),
      kind TEXT,
      error TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_scan_results_run ON scan_results(run_id);

    -- Current state per configured source; what the review agent reads.
    CREATE TABLE IF NOT EXISTS source_health (
      item_id INTEGER NOT NULL,
      source_key TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('ok','failing','replaced','paused')),
      last_checked_at TIMESTAMPTZ NOT NULL,
      last_success_at TIMESTAMPTZ,
      failing_since TIMESTAMPTZ,
      consecutive_failures INTEGER NOT NULL DEFAULT 0,
      last_kind TEXT,
      last_error TEXT,
      stand_in_url TEXT,
      PRIMARY KEY (item_id, source_key)
    );
  `);
}
