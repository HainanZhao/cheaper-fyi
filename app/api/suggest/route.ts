import { NextResponse } from "next/server";
import { searchPreview } from "../../../lib/item-preview";
import { searchCatalogue } from "../../../lib/search";

export const dynamic = "force-dynamic";

/** Top suggestions for the homepage search box; keeps the product list out of the HTML. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get("q") ?? "";
  if (!q.trim()) return NextResponse.json({ hits: [], total: 0 });
  const result = await searchCatalogue(q, 1);
  return NextResponse.json({
    total: result.total,
    hits: result.hits.slice(0, 8).map(hit => {
      const preview = searchPreview(hit);
      return { id: hit.id, name: hit.name, ...preview, price: preview.price ?? "No price yet" };
    }),
  }, { headers: { "Cache-Control": "public, max-age=30, s-maxage=300, stale-while-revalidate=60" } });
}
