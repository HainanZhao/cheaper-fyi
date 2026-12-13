import { NextResponse } from "next/server";
import { hasDb, query } from "../../../../lib/db";
import { blobConfigured, uploadProductImage } from "../../../../lib/blob";
import { ensureScanSchema } from "../../../../lib/migrate";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Moves product photos from Postgres to Vercel Blob, a batch at a time.
 *
 *   GET  /api/images/migrate            counts only
 *   POST /api/images/migrate?limit=20   uploads up to 20 images without a blob_url
 *
 * Run it repeatedly until remaining is 0. Images are also moved lazily the first
 * time /api/product-image/<hash> is requested.
 * Auth: `Authorization: Bearer $READER_TOKEN` (falls back to CRON_SECRET).
 */

const unavailable = () => NextResponse.json({ ok: false, error: "READER_TOKEN (or CRON_SECRET) is not set" }, { status: 501 });

function authorised(req: Request): boolean {
  const token = process.env.READER_TOKEN || process.env.CRON_SECRET;
  return Boolean(token) && req.headers.get("authorization") === `Bearer ${token}`;
}

async function counts() {
  const [row] = await query<{ total: string; migrated: string }>(
    "SELECT count(*) AS total, count(blob_url) AS migrated FROM product_images",
  );
  return { total: Number(row.total), onBlob: Number(row.migrated), remaining: Number(row.total) - Number(row.migrated) };
}

export async function GET(req: Request) {
  if (!authorised(req)) return process.env.READER_TOKEN || process.env.CRON_SECRET
    ? NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 })
    : unavailable();
  if (!hasDb()) return NextResponse.json({ ok: false, error: "DATABASE_URL is not set" }, { status: 501 });
  await ensureScanSchema();
  return NextResponse.json({ ok: true, blob: blobConfigured(), ...await counts() });
}

export async function POST(req: Request) {
  if (!authorised(req)) return process.env.READER_TOKEN || process.env.CRON_SECRET
    ? NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 })
    : unavailable();
  if (!hasDb()) return NextResponse.json({ ok: false, error: "DATABASE_URL is not set" }, { status: 501 });
  await ensureScanSchema();
  if (!blobConfigured()) return NextResponse.json({ ok: false, error: "BLOB_READ_WRITE_TOKEN / BLOB_STORE_ID is not set" }, { status: 501 });

  // ?prune=1 clears bytes for rows already on Blob (after an earlier migration).
  const prune = new URL(req.url).searchParams.get("prune") === "1";
  if (prune) {
    const pruned = await query<{ count: string }>(
      "WITH cleared AS (UPDATE product_images SET data = NULL WHERE blob_url IS NOT NULL AND data IS NOT NULL RETURNING 1) SELECT count(*) AS count FROM cleared",
    );
    return NextResponse.json({ ok: true, pruned: Number(pruned[0].count), ...await counts() });
  }

  const limit = Math.min(Math.max(Number(new URL(req.url).searchParams.get("limit") ?? 20) || 20, 1), 40);
  const rows = await query<{ hash: string; content_type: string; data: Buffer | null }>(
    "SELECT hash, content_type, data FROM product_images WHERE blob_url IS NULL ORDER BY hash LIMIT $1", [limit],
  );

  let migrated = 0;
  const failed: string[] = [];
  for (const row of rows) {
    if (!row.data) {
      failed.push(row.hash);
      continue;
    }
    const url = await uploadProductImage(row.hash, row.data, row.content_type);
    if (!url) {
      failed.push(row.hash);
      continue;
    }
    await query("UPDATE product_images SET blob_url = $2, data = NULL WHERE hash = $1", [row.hash, url]);
    migrated++;
  }

  return NextResponse.json({ ok: true, migrated, failed: failed.length, ...await counts() });
}
