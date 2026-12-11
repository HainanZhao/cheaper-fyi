import { NextResponse } from "next/server";
import { refreshSite } from "../../../lib/revalidate";

export const dynamic = "force-dynamic";

/**
 * Called by the GitHub Actions scan after it writes new prices, so cached pages
 * are rebuilt on the next visit. Auth: `Authorization: Bearer $REVALIDATE_SECRET`.
 */
export async function POST(req: Request) {
  const secret = process.env.REVALIDATE_SECRET;
  if (!secret) return NextResponse.json({ ok: false, error: "REVALIDATE_SECRET is not set" }, { status: 501 });
  if (req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  refreshSite();
  return NextResponse.json({ ok: true, revalidatedAt: new Date().toISOString() });
}
