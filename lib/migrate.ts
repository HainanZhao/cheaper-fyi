import { query } from "./db";
import { DISCOVERED_ITEM_START } from "./usage";

const SCHEMA = `

    ALTER TABLE observations ADD COLUMN IF NOT EXISTS method TEXT;
    ALTER TABLE observations ADD COLUMN IF NOT EXISTS note TEXT;
    ALTER TABLE observations ADD COLUMN IF NOT EXISTS regular_price_sgd NUMERIC(10,2);
    CREATE TABLE IF NOT EXISTS product_images (
      hash TEXT PRIMARY KEY,
      content_type TEXT NOT NULL,
      data BYTEA NOT NULL
    );
    ALTER TABLE product_images ADD COLUMN IF NOT EXISTS blob_url TEXT;
    -- Once a photo is on Blob its bytes are dropped; new rows still arrive with data.
    ALTER TABLE product_images ALTER COLUMN data DROP NOT NULL;
    ALTER TABLE observations ADD COLUMN IF NOT EXISTS image_hash TEXT REFERENCES product_images(hash);
    ALTER TABLE observations ADD COLUMN IF NOT EXISTS image_source_url TEXT;

    CREATE SEQUENCE IF NOT EXISTS discovered_item_id_seq START WITH ${DISCOVERED_ITEM_START};
    CREATE TABLE IF NOT EXISTS discovered_sources (
      product_key TEXT PRIMARY KEY,
      item_id INTEGER NOT NULL UNIQUE DEFAULT nextval('discovered_item_id_seq')
        REFERENCES items(id) DEFERRABLE INITIALLY DEFERRED,
      retailer TEXT NOT NULL,
      url TEXT NOT NULL,
      product_name TEXT NOT NULL
    );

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

    -- Configurable readers: a shop page described as data, versioned so an upgrade
    -- can be tested and rolled back without a deploy. Sources pin "key" or "key@version".
    CREATE TABLE IF NOT EXISTS readers (
      key TEXT NOT NULL,
      version INTEGER NOT NULL,
      recipe JSONB NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (key, version)
    );

    -- Sources added through the API; the scan merges them with data/sources.json.
    CREATE TABLE IF NOT EXISTS db_sources (
      id SERIAL PRIMARY KEY,
      item_id INTEGER NOT NULL,
      retailer TEXT NOT NULL,
      url TEXT NOT NULL,
      search TEXT,
      match TEXT[] NOT NULL,
      exclude TEXT[],
      scale NUMERIC,
      per_weight_kg NUMERIC,
      variant INTEGER,
      offer_match TEXT,
      reader TEXT,
      options JSONB,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (item_id, url)
    );
    ALTER TABLE db_sources ADD COLUMN IF NOT EXISTS options JSONB;
`;

/**
 * Idempotent schema setup for the scan pipeline; safe to run before every scan.
 * Sharded scans run this in parallel, so a lost DDL race ("duplicate object")
 * is retried once instead of failing the job.
 */
export async function ensureScanSchema() {
  try {
    await query(SCHEMA);
  } catch (error) {
    if (!/duplicate (key value violates unique constraint|object|table)/i.test(String(error))) throw error;
    await query(SCHEMA);
  }
}
