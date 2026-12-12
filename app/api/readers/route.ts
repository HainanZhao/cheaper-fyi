import { NextResponse } from "next/server";
import { hasDb } from "../../../lib/db";
import { ensureScanSchema } from "../../../lib/migrate";
import { ExtractError } from "../../../lib/pricing/extract";
import { extractWithRecipe, validateRecipe, type Recipe } from "../../../lib/pricing/recipe";
import { listRecipes, setRecipes } from "../../../lib/pricing/recipe-registry";
import { loadReaders, saveRecipe, setRecipeEnabled } from "../../../lib/pricing/recipes-db";

export const dynamic = "force-dynamic";

/**
 * Configurable readers, so a shop page can be described, tested and enabled
 * without a deploy.
 *
 *   GET  /api/readers                 list enabled/known versions
 *   POST /api/readers                 { recipe, testUrl?, enable? }
 *        - always validates the shape
 *        - with testUrl: fetches the page and returns what the recipe reads
 *        - with enable: stores a new version (after a successful test, if given)
 *   POST /api/readers                 { key, version, enabled } toggles a version
 *
 * Auth: `Authorization: Bearer $READER_TOKEN` (falls back to CRON_SECRET).
 */

const UA = "Mozilla/5.0 (compatible; cheaper.fyi recipe tester; +https://cheaper.fyi)";

function authorised(req: Request): boolean {
  const token = process.env.READER_TOKEN || process.env.CRON_SECRET;
  return Boolean(token) && req.headers.get("authorization") === `Bearer ${token}`;
}

const unavailable = () => NextResponse.json({ ok: false, error: "READER_TOKEN (or CRON_SECRET) is not set" }, { status: 501 });
const unauthorised = () => NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

export async function GET(req: Request) {
  if (!authorised(req)) return process.env.READER_TOKEN || process.env.CRON_SECRET ? unauthorised() : unavailable();
  if (!hasDb()) return NextResponse.json({ ok: false, error: "DATABASE_URL is not set" }, { status: 501 });
  await ensureScanSchema();
  const readers = await loadReaders();
  setRecipes(readers);
  return NextResponse.json({
    ok: true,
    readers: readers.map(({ key, version, recipe }) => ({
      key, version, hosts: recipe.hosts, format: recipe.format, note: recipe.note ?? null,
    })),
    loaded: listRecipes(),
  });
}

export async function POST(req: Request) {
  if (!authorised(req)) return process.env.READER_TOKEN || process.env.CRON_SECRET ? unauthorised() : unavailable();
  if (!hasDb()) return NextResponse.json({ ok: false, error: "DATABASE_URL is not set" }, { status: 501 });
  await ensureScanSchema();

  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ ok: false, error: "body must be JSON" }, { status: 400 });

  // Toggle an existing version.
  if (typeof body.key === "string" && typeof body.version === "number" && typeof body.enabled === "boolean") {
    const changed = await setRecipeEnabled(body.key, body.version, body.enabled);
    if (!changed) return NextResponse.json({ ok: false, error: "no such reader version" }, { status: 404 });
    const readers = await loadReaders();
    setRecipes(readers);
    return NextResponse.json({ ok: true, key: body.key, version: body.version, enabled: body.enabled });
  }

  const parsed = validateRecipe(body.recipe);
  if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
  const recipe: Recipe = parsed.recipe;

  // Test against a live page (or the source's pinned URL).
  let preview: Record<string, unknown> | null = null;
  if (typeof body.testUrl === "string") {
    let url: URL;
    try {
      url = new URL(body.testUrl);
    } catch {
      return NextResponse.json({ ok: false, error: "testUrl must be an absolute URL" }, { status: 400 });
    }
    if (!recipe.hosts.some((h) => url.hostname.toLowerCase().replace(/^www\./, "") === h || url.hostname.endsWith(`.${h}`))) {
      return NextResponse.json({ ok: false, error: `testUrl is not on ${recipe.hosts.join(", ")}` }, { status: 400 });
    }
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: recipe.format === "json" ? "application/json" : "text/html", "Accept-Language": "en-SG,en;q=0.9" },
      redirect: "follow",
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    }).catch((error) => error as Error);
    if (res instanceof Error) return NextResponse.json({ ok: false, error: `fetch failed: ${res.message}` }, { status: 502 });
    if (!res.ok) return NextResponse.json({ ok: false, error: `page returned HTTP ${res.status}` }, { status: 502 });
    const bodyText = await res.text();
    try {
      preview = { url: res.url, ...extractWithRecipe(recipe, bodyText, res.url) };
    } catch (error) {
      if (error instanceof ExtractError) return NextResponse.json({ ok: false, error: error.message, kind: error.kind }, { status: 422 });
      throw error;
    }
    // A test that finds a non-SGD price would be stored with a currency the scan rejects anyway.
    if (body.enable && String(preview.currency).toUpperCase() !== "SGD") {
      return NextResponse.json({ ok: false, error: `price is in ${preview.currency}, not SGD`, preview }, { status: 422 });
    }
  } else if (body.enable) {
    return NextResponse.json({ ok: false, error: "enable needs a testUrl so the recipe is proven before it is stored" }, { status: 400 });
  }

  let version: number | null = null;
  if (body.enable) {
    version = await saveRecipe(recipe, typeof body.note === "string" ? body.note : undefined);
    setRecipes(await loadReaders());
  }

  return NextResponse.json({ ok: true, key: recipe.key, version, preview, stored: version !== null });
}
