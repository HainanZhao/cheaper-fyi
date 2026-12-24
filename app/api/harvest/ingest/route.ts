import { NextResponse } from "next/server";
import { hasDb, query } from "../../../../lib/db";
import { refreshSite } from "../../../../lib/revalidate";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Ingest pre-fetched shop deals (Sheng Siong products, Lazada discounts) from a
 * harvester that can reach those sites. Each entry becomes a tracked item with
 * one price observation; repeat entries add a fresh observation.
 *
 *   POST /api/harvest/ingest { entries: [...], finish?: boolean }
 * Auth: `Authorization: Bearer $SCAN_REVIEW_TOKEN`.
 */

type Entry = {
  kind: "shengsiong" | "lazada" | "yuehwa";
  url: string;
  name: string;
  price: number;
  regularPrice?: number;
  imageUrl: string;
  category: string;
  unit: string;
  group: "core" | "durables" | "optional";
  note?: string | null;
};

const GROUPS = ["core", "durables", "optional"] as const;
const MAX_ENTRIES = 100;

export async function POST(req: Request) {
  const token = process.env.SCAN_REVIEW_TOKEN;
  if (!token) return NextResponse.json({ ok: false, error: "SCAN_REVIEW_TOKEN is not set" }, { status: 501 });
  if (req.headers.get("authorization") !== `Bearer ${token}`) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!hasDb()) return NextResponse.json({ ok: false, error: "DATABASE_URL is not set" }, { status: 501 });

  const body = await req.json().catch(() => null) as { entries?: unknown; finish?: unknown } | null;
  if (!body || (body.entries !== undefined && !Array.isArray(body.entries))) return NextResponse.json({ ok: false, error: "entries must be an array" }, { status: 400 });
  const raw = Array.isArray(body.entries) ? body.entries : [];
  if (raw.length > MAX_ENTRIES) return NextResponse.json({ ok: false, error: `at most ${MAX_ENTRIES} entries per call` }, { status: 400 });

  const entries: Entry[] = [];
  for (const value of raw) {
    const entry = value as Record<string, unknown>;
    const url = typeof entry.url === "string" ? entry.url : "";
    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    const price = Number(entry.price);
    const imageUrl = typeof entry.imageUrl === "string" ? entry.imageUrl : "";
    const category = typeof entry.category === "string" ? entry.category : "";
    const unit = typeof entry.unit === "string" ? entry.unit : "each";
    const kind = entry.kind === "shengsiong" || entry.kind === "lazada" || entry.kind === "yuehwa" ? entry.kind : null;
    if (!kind || !/^https:\/\//.test(url) || !name || !(price > 0) || !imageUrl || !category || !GROUPS.includes(entry.group as never)) continue;
    const regularPrice = entry.regularPrice === undefined ? undefined : Number(entry.regularPrice);
    entries.push({
      kind, url, name, price, imageUrl, category, unit, group: entry.group as Entry["group"],
      regularPrice: Number.isFinite(regularPrice) && regularPrice! > price ? regularPrice : undefined,
      note: typeof entry.note === "string" ? entry.note : null,
    });
  }

  const existing = new Map<string, number>();
  const rows = await query<{ source_url: string; item_id: number }>(
    "SELECT DISTINCT ON (source_url) source_url, item_id FROM observations WHERE source_url IS NOT NULL ORDER BY source_url, observed_at DESC",
  );
  for (const row of rows) existing.set(row.source_url, row.item_id);
  const recent = new Map<string, { price: number; regular: number | null; at: number }>();
  const deals = await query<{ source_url: string; price_sgd: string; regular_price_sgd: string | null; observed_at: Date }>(
    "SELECT DISTINCT ON (source_url) source_url, price_sgd, regular_price_sgd, observed_at FROM observations WHERE source_url IS NOT NULL ORDER BY source_url, observed_at DESC",
  );
  for (const deal of deals) recent.set(deal.source_url, {
    price: Number(deal.price_sgd),
    regular: deal.regular_price_sgd === null ? null : Number(deal.regular_price_sgd),
    at: new Date(deal.observed_at).getTime(),
  });

  const observedAt = new Date().toISOString();
  let added = 0;
  let updated = 0;
  for (const entry of entries) {
    const prev = recent.get(entry.url);
    if (prev && Math.abs(prev.price - entry.price) < 0.01 && (prev.regular ?? undefined) === entry.regularPrice &&
        Date.now() - prev.at < 12 * 3600_000) continue;
    let itemId = existing.get(entry.url);
    if (!itemId) {
      const [item] = await query<{ id: number }>(
        `INSERT INTO items (id, name, category, unit, grp, switchable)
         VALUES (nextval('discovered_item_id_seq'), $1, $2, $3, $4, 'switchable') RETURNING id`,
        [entry.name, entry.category, entry.unit, entry.group],
      );
      itemId = item.id;
      existing.set(entry.url, itemId);
      added++;
    } else {
      updated++;
    }
    await query(
      `INSERT INTO observations (item_id, observed_at, price_sgd, retailer, source_url, method, note, regular_price_sgd, image_source_url)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (item_id, observed_at, price_sgd) DO NOTHING`,
      [itemId, observedAt, entry.price, entry.kind === "lazada" ? "Lazada" : entry.kind === "yuehwa" ? "Yue Hwa" : "Sheng Siong", entry.url, entry.kind,
        entry.note, entry.regularPrice ?? null, entry.imageUrl],
    );
    recent.set(entry.url, { price: entry.price, regular: entry.regularPrice ?? null, at: Date.now() });
  }

  if (body.finish !== false) await refreshSite();
  return NextResponse.json({ ok: true, received: entries.length, added, updated, refreshed: body.finish !== false });
}
