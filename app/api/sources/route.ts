import { NextResponse } from "next/server";
import { hasDb, query } from "../../../lib/db";
import { ensureScanSchema } from "../../../lib/migrate";
import { checkSource } from "../../../lib/pricing/check";
import { findRecipe } from "../../../lib/pricing/recipe-registry";
import { addDbSource, createItem, loadDbSources, refreshRecipeRegistry } from "../../../lib/pricing/recipes-db";

export const dynamic = "force-dynamic";

/**
 * Sources that live in the database instead of data/sources.json, so a new item or
 * pin can be added without a deploy.
 *
 *   GET  /api/sources
 *   POST /api/sources { itemId } | { item: { name, category, unit, group } },
 *                     retailer, url, match[], reader?, search?, exclude?, scale?,
 *                     perWeightKg?, variant?, offerMatch?, note?, test?, force?
 *
 * The source is read once against the live page before it is stored; `force: true`
 * stores it anyway. Auth: `Authorization: Bearer $READER_TOKEN` (falls back to CRON_SECRET).
 */

const unauthorised = () => NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
const unavailable = () => NextResponse.json({ ok: false, error: "READER_TOKEN (or CRON_SECRET) is not set" }, { status: 501 });

function authorised(req: Request): boolean {
  const token = process.env.READER_TOKEN || process.env.CRON_SECRET;
  return Boolean(token) && req.headers.get("authorization") === `Bearer ${token}`;
}

const GROUPS = ["core", "durables", "optional"] as const;

export async function GET(req: Request) {
  if (!authorised(req)) return process.env.READER_TOKEN || process.env.CRON_SECRET ? unauthorised() : unavailable();
  if (!hasDb()) return NextResponse.json({ ok: false, error: "DATABASE_URL is not set" }, { status: 501 });
  await ensureScanSchema();
  const sources = await loadDbSources();
  return NextResponse.json({ ok: true, count: sources.length, sources });
}

export async function POST(req: Request) {
  if (!authorised(req)) return process.env.READER_TOKEN || process.env.CRON_SECRET ? unauthorised() : unavailable();
  if (!hasDb()) return NextResponse.json({ ok: false, error: "DATABASE_URL is not set" }, { status: 501 });
  await ensureScanSchema();
  await refreshRecipeRegistry();

  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ ok: false, error: "body must be JSON" }, { status: 400 });

  let url: URL;
  try {
    url = new URL(String(body.url));
  } catch {
    return NextResponse.json({ ok: false, error: "url must be an absolute URL" }, { status: 400 });
  }
  if (url.protocol !== "https:") return NextResponse.json({ ok: false, error: "url must be https" }, { status: 400 });

  const match = Array.isArray(body.match) ? body.match.filter((m): m is string => typeof m === "string" && m.trim().length > 0) : [];
  if (match.length === 0) return NextResponse.json({ ok: false, error: "match must list the words the product name contains" }, { status: 400 });
  if (typeof body.retailer !== "string" || !body.retailer.trim()) return NextResponse.json({ ok: false, error: "retailer is required" }, { status: 400 });

  const reader = typeof body.reader === "string" && body.reader ? body.reader : undefined;
  if (reader && !findRecipe(reader)) {
    return NextResponse.json({ ok: false, error: `reader "${reader}" is not enabled — POST /api/readers first` }, { status: 422 });
  }

  const item = body.item as Record<string, unknown> | undefined;
  let itemId = typeof body.itemId === "number" ? body.itemId : null;
  if (itemId === null) {
    if (!item || typeof item.name !== "string" || typeof item.category !== "string" || typeof item.unit !== "string" || !GROUPS.includes(item.group as never)) {
      return NextResponse.json({ ok: false, error: "give itemId, or item { name, category, unit, group: core|durables|optional }" }, { status: 400 });
    }
  }

  const source = {
    itemId: itemId ?? 0,
    retailer: body.retailer.trim(),
    url: url.toString(),
    match,
    search: typeof body.search === "string" && body.search ? body.search : undefined,
    exclude: Array.isArray(body.exclude) ? body.exclude.filter((w): w is string => typeof w === "string") : undefined,
    scale: typeof body.scale === "number" ? body.scale : undefined,
    perWeightKg: typeof body.perWeightKg === "number" ? body.perWeightKg : undefined,
    variant: typeof body.variant === "number" ? body.variant : undefined,
    offerMatch: typeof body.offerMatch === "string" ? body.offerMatch : undefined,
    reader,
    note: typeof body.note === "string" ? body.note : undefined,
  };

  let check: unknown = null;
  if (body.test !== false) {
    check = await checkSource(source, null);
    if (!(check as { ok?: boolean }).ok && body.force !== true) {
      return NextResponse.json({ ok: false, error: "the page did not pass the scan checks — fix the source/recipe or pass force: true", check }, { status: 422 });
    }
  }

  // Only create the item once the page has passed, so a bad source leaves no orphan.
  if (itemId === null && item) {
    itemId = await createItem({
      name: item.name as string,
      category: item.category as string,
      unit: item.unit as string,
      group: item.group as (typeof GROUPS)[number],
      switchable: item.switchable === "fixed" ? "fixed" : "switchable",
    });
  }
  const stored = { ...source, itemId: itemId ?? 0 };
  await addDbSource(stored);
  return NextResponse.json({ ok: true, itemId, source: stored, check, stored: true });
}
