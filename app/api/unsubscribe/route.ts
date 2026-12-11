import { NextResponse } from "next/server";
import { hasDb } from "../../../lib/db";
import { unsubscribeByToken, validUnsubToken } from "../../../lib/subscribers";

/**
 * POST /api/unsubscribe?t=TOKEN — used by the button on /unsubscribe and by mail apps'
 * one-click Unsubscribe (RFC 8058: form body "List-Unsubscribe=One-Click").
 * Unsubscribing only ever happens on POST, so link scanners that open emails can't trigger it.
 */
export async function POST(req: Request) {
  const url = new URL(req.url);
  const form = await req.formData().catch(() => null);
  const token = url.searchParams.get("t") ?? form?.get("t");
  const oneClick = form?.get("List-Unsubscribe") === "One-Click";
  if (!validUnsubToken(token)) return NextResponse.json({ ok: false, error: "invalid_token" }, { status: 400 });
  if (!hasDb()) return NextResponse.json({ ok: false, error: "database_not_connected" }, { status: 503 });
  const found = await unsubscribeByToken(token);
  if (oneClick) return NextResponse.json({ ok: true, found });
  return NextResponse.redirect(new URL(`/unsubscribe?done=1`, url), 303);
}

/** Opening the API link directly shows the confirmation page instead of acting. */
export function GET(req: Request) {
  const url = new URL(req.url);
  const t = url.searchParams.get("t") ?? "";
  return NextResponse.redirect(new URL(`/unsubscribe?t=${encodeURIComponent(t)}`, url), 303);
}
