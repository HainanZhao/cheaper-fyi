import { NextResponse } from "next/server";

/**
 * Daily refresh endpoint (Vercel Cron calls this at 00:30 UTC / 08:30 SGT).
 *
 * NOT YET IMPLEMENTED — honest gap, do not fake it:
 * the old Muse tracker found prices with an agent web search, which this
 * site does not have. A real refresh needs a price-search provider
 * (e.g. a search API key in PRICE_SEARCH_API_KEY, or retailer pages
 * scraped per item) plus the same-model / same-retailer / current-price
 * checks that caught the Dec 7–8 false drops. Until then this endpoint
 * returns 501 and no prices are invented or overwritten.
 *
 * Manual refresh in the meantime: add an observation with POST /api/seed
 * (DB) or edit data/seed.json and redeploy.
 */
export async function GET() {
  return NextResponse.json(
    {
      ok: false,
      error: "refresh_not_configured",
      detail:
        "No price-search provider is configured. Set PRICE_SEARCH_API_KEY and implement the per-item fetch + same-model/same-retailer/current-price checks before enabling daily refresh.",
    },
    { status: 501 },
  );
}

export const POST = GET;
