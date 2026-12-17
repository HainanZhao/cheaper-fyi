import { NextResponse } from "next/server";
import { refreshSite } from "../../../lib/revalidate";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Called by the GitHub Actions scan after it writes new prices: publishes the
 * catalogue, then clears cached pages. ?full=1 re-reads all history, for when
 * existing rows were edited. Auth: `Authorization: Bearer $REVALIDATE_SECRET`.
 */
export async function POST(req: Request) {
  const secret = process.env.REVALIDATE_SECRET;
  if (!secret) return NextResponse.json({ ok: false, error: "REVALIDATE_SECRET is not set" }, { status: 501 });
  if (req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  await refreshSite({ full: new URL(req.url).searchParams.has("full") });
  return NextResponse.json({ ok: true, revalidatedAt: new Date().toISOString() });
}
