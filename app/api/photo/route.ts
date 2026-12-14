import { NextResponse } from "next/server";

/**
 * Image proxy for retailer photos we do not want to copy into storage.
 *
 * The scan records the source URL; this route fetches it once per cache window
 * and the edge serves it afterwards. Retailer CDNs block obvious hotlinking and
 * their signed URLs expire, which is why the browser cannot use them directly.
 *
 *   GET /api/photo?u=<https image URL>
 */

const HOSTS = new Set([
  "media.nedigital.sg",
  "cdn.shopify.com",
  "www.ikea.com",
  "static.nike.com",
  "contents.mediadecathlon.com",
  "images.samsung.com",
  "m.media-amazon.com",
  "img.kwcdn.com",
  "www.gaincity.com",
  "static.gaincity.com",
  "cdn.bestdenki.com.sg",
  "www.bestdenki.com.sg",
]);

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36";

export async function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get("u");
  if (!raw) return new Response(null, { status: 404 });

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return NextResponse.json({ ok: false, error: "bad url" }, { status: 400 });
  }
  if (url.protocol !== "https:" || !HOSTS.has(url.hostname)) {
    return NextResponse.json({ ok: false, error: "host not allowed" }, { status: 400 });
  }

  const upstream = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "image/avif,image/webp,image/*,*/*;q=0.8" },
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  }).catch(() => null);
  if (!upstream?.ok || !upstream.body) return new Response(null, { status: 404 });

  const type = upstream.headers.get("content-type") ?? "";
  if (!type.startsWith("image/")) {
    await upstream.body.cancel();
    return new Response(null, { status: 404 });
  }

  return new Response(upstream.body, {
    headers: {
      "Content-Type": type,
      // Signed retailer URLs can expire, so the edge copy has a bounded life.
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      "Vercel-CDN-Cache-Control": "public, max-age=604800, stale-while-revalidate=604800",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
