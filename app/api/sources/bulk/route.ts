import { NextResponse } from "next/server";
import { hasDb, query } from "../../../../lib/db";
import { ensureScanSchema } from "../../../../lib/migrate";
import { findRecipe } from "../../../../lib/pricing/recipe-registry";
import { addDbSource, createItem, refreshRecipeRegistry } from "../../../../lib/pricing/recipes-db";

export const dynamic = "force-dynamic";

/**
 * Bulk import of sources, used to seed coverage from shop listing pages where the
 * harvester has already read the name and price. Unlike /api/sources it does not
 * re-read each page (that would make a 500-item import take an hour); the URLs
 * come from an in-stock listing and the nightly scan verifies them.
 *
 *   POST /api/sources/bulk { items: [ { item: { name, category, unit, group },
 *        retailer, url, match[], reader?, scale?, perWeightKg?, note? } ] }
 *
 * Auth: `Authorization: Bearer $READER_TOKEN` (falls back to CRON_SECRET).
 */

const GROUPS = ["core", "durables", "optional"] as const;
const MAX_ITEMS = 250;

const unavailable = () => NextResponse.json({ ok: false, error: "READER_TOKEN (or CRON_SECRET) is not set" }, { status: 501 });

function authorised(req: Request): boolean {
  const token = process.env.READER_TOKEN || process.env.CRON_SECRET;
  return Boolean(token) && req.headers.get("authorization") === `Bearer ${token}`;
}

export async function POST(req: Request) {
  if (!authorised(req)) return process.env.READER_TOKEN || process.env.CRON_SECRET
    ? NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 })
    : unavailable();
  if (!hasDb()) return NextResponse.json({ ok: false, error: "DATABASE_URL is not set" }, { status: 501 });
  await ensureScanSchema();
  await refreshRecipeRegistry();

  const body = await req.json().catch(() => null) as { items?: unknown } | null;
  const items = Array.isArray(body?.items) ? body.items : null;
  if (!items) return NextResponse.json({ ok: false, error: "items must be an array" }, { status: 400 });
  if (items.length > MAX_ITEMS) return NextResponse.json({ ok: false, error: `at most ${MAX_ITEMS} items per call` }, { status: 400 });

  const existing = new Set(
    (await query<{ url: string }>("SELECT url FROM db_sources UNION SELECT url FROM discovered_sources")).map((r) => r.url),
  );

  const added: { itemId: number; name: string; url: string }[] = [];
  const skipped: { url: string; reason: string }[] = [];

  for (const raw of items) {
    const entry = raw as Record<string, unknown>;
    const item = entry.item as Record<string, unknown> | undefined;
    const url = typeof entry.url === "string" ? entry.url : "";
    const retailer = typeof entry.retailer === "string" ? entry.retailer.trim() : "";
    const match = Array.isArray(entry.match) ? entry.match.filter((m): m is string => typeof m === "string" && m.trim().length > 0) : [];
    const reader = typeof entry.reader === "string" && entry.reader ? entry.reader : undefined;
    const options = entry.options && typeof entry.options === "object" && !Array.isArray(entry.options)
      ? entry.options as Record<string, unknown>
      : undefined;

    if (!/^https:\/\//.test(url)) {
      skipped.push({ url, reason: "url must be https" });
      continue;
    }
    if (existing.has(url)) {
      skipped.push({ url, reason: "already tracked" });
      continue;
    }
    if (!retailer || match.length === 0) {
      skipped.push({ url, reason: "retailer and match are required" });
      continue;
    }
    if (reader && !findRecipe(reader)) {
      skipped.push({ url, reason: `reader "${reader}" is not enabled` });
      continue;
    }
    if (!item || typeof item.name !== "string" || typeof item.category !== "string" || typeof item.unit !== "string" || !GROUPS.includes(item.group as never)) {
      skipped.push({ url, reason: "item { name, category, unit, group } is required" });
      continue;
    }

    const itemId = await createItem({
      name: item.name,
      category: item.category,
      unit: item.unit,
      group: item.group as (typeof GROUPS)[number],
      switchable: item.switchable === "fixed" ? "fixed" : "switchable",
    });
    await addDbSource({
      itemId,
      retailer,
      url,
      match,
      reader,
      options,
      scale: typeof entry.scale === "number" ? entry.scale : undefined,
      perWeightKg: typeof entry.perWeightKg === "number" ? entry.perWeightKg : undefined,
      note: typeof entry.note === "string" ? entry.note : "bulk import",
    });
    existing.add(url);
    added.push({ itemId, name: item.name, url });
  }

  return NextResponse.json({ ok: true, added: added.length, skipped: skipped.length, items: added, skippedItems: skipped.slice(0, 50) });
}
