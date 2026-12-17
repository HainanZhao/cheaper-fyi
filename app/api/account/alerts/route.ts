import { NextResponse } from "next/server";
import { getAlertSettings, itemNames, saveAlertSettings } from "../../../../lib/account";
import { signedInEmail } from "../../../../lib/auth";
import { requestBrand } from "../../../../lib/brand";
import { hasDb } from "../../../../lib/db";
import { mailConfigured, sendWelcomeEmail } from "../../../../lib/email";
import { parseAlertTags } from "../../../../lib/tags";

export const dynamic = "force-dynamic";

async function guard() {
  const email = await signedInEmail();
  if (!email) return { error: NextResponse.json({ ok: false, error: "not_signed_in" }, { status: 401 }) };
  if (!hasDb()) return { error: NextResponse.json({ ok: false, error: "database_not_connected" }, { status: 503 }) };
  return { email };
}

export async function GET() {
  const g = await guard();
  if (g.error) return g.error;
  return NextResponse.json({ ok: true, email: g.email, ...(await getAlertSettings(g.email)) });
}

/**
 * PUT { subscribed, tags, itemIds } replaces the choices; PUT { addItemId } follows one more
 * product (and turns alerts on). Same-origin only: the session cookie is SameSite=Lax and
 * the body must be JSON, so other sites can't submit it.
 */
export async function PUT(req: Request) {
  const g = await guard();
  if (g.error) return g.error;
  if (!req.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 415 });
  }
  const body = (await req.json().catch(() => null)) as { subscribed?: unknown; tags?: unknown; itemIds?: unknown; addItemId?: unknown } | null;
  const current = await getAlertSettings(g.email);
  let next: { subscribed: boolean; tags: ReturnType<typeof parseAlertTags>; itemIds: number[] };
  if (body && body.addItemId !== undefined) {
    const id = body.addItemId;
    if (!Number.isSafeInteger(id) || (id as number) < 1) return NextResponse.json({ ok: false, error: "invalid_items" }, { status: 400 });
    next = { subscribed: true, tags: current.tags, itemIds: [...new Set([...current.items.map((i) => i.id), id as number])] };
  } else {
    const tags = parseAlertTags(body?.tags);
    const ids = body?.itemIds;
    if (typeof body?.subscribed !== "boolean" || !tags || !Array.isArray(ids) || ids.length > 100 ||
        ids.some((id) => !Number.isSafeInteger(id) || id < 1)) {
      return NextResponse.json({ ok: false, error: "invalid_request" }, { status: 400 });
    }
    next = { subscribed: body.subscribed, tags, itemIds: [...new Set(ids as number[])] };
  }
  const names = await itemNames(next.itemIds);
  if (!names) return NextResponse.json({ ok: false, error: "invalid_items" }, { status: 400 });
  const { turnedOnToken } = await saveAlertSettings(g.email, { subscribed: next.subscribed, tags: next.tags!, itemIds: next.itemIds }, requestBrand(req));
  if (turnedOnToken && mailConfigured()) {
    await sendWelcomeEmail(g.email, turnedOnToken, next.tags!, next.itemIds.map((id) => ({ id, name: names.get(id)! })), requestBrand(req));
  }
  return NextResponse.json({ ok: true, email: g.email, ...(await getAlertSettings(g.email)) });
}
