import { NextResponse } from "next/server";

/**
 * Image proxy for retailer photos we do not want to copy into storage.
 *
 *   GET /api/photo?u=<image URL or local path>&w=<width>
 *
 * The scan records the source URL; this route fetches it once per cache window
 * and the edge serves it afterwards. `w` (one of the allowed widths) resizes to
 * WebP before caching, so phones fetch a small variant and desktops a large one
 * via the browser's srcset selection.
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
  "www.each-a-cup.com",
  "ssecomm.s3.ap-southeast-1.amazonaws.com",
  "sg-live-01.slatic.net",
  "sg-live-02.slatic.net",
  "sg-test-11.slatic.net",
  "filebroker-cdn.lazada.sg",
  "laz-img-sg.alicdn.com",
]);
const WIDTHS = new Set([48, 96, 160, 256, 384, 640, 960, 1280]);
const LOCAL_PATHS = ["/api/product-image/", "/catalog/"];
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36";

export async function GET(req: Request) {
  const requestUrl = new URL(req.url);
  const raw = requestUrl.searchParams.get("u");
  if (!raw) return new Response(null, { status: 404 });

  let url: URL;
  try {
    url = new URL(raw, requestUrl.origin);
  } catch {
    return NextResponse.json({ ok: false, error: "bad url" }, { status: 400 });
  }
  const local = url.origin === requestUrl.origin && LOCAL_PATHS.some((path) => url.pathname.startsWith(path));
  const blob = url.protocol === "https:" && url.hostname.endsWith(".public.blob.vercel-storage.com");
  if (!local && !blob && (url.protocol !== "https:" || !HOSTS.has(url.hostname))) {
    return NextResponse.json({ ok: false, error: "host not allowed" }, { status: 400 });
  }

  const widthParam = Number(requestUrl.searchParams.get("w"));
  const targetWidth = WIDTHS.has(widthParam) ? widthParam : null;

  const upstream = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "image/avif,image/webp,image/*,*/*;q=0.8" },
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  }).catch(() => null);
  if (!upstream?.ok || !upstream.body) return new Response(null, { status: 404 });

  let type = upstream.headers.get("content-type") ?? "";
  // Some shops serve product photos from S3 buckets with a generic content type.
  if (!type.startsWith("image/") && /^(application\/octet-stream|binary\/octet-stream)$/i.test(type.split(";")[0].trim())) {
    const ext = url.pathname.match(/\.(jpe?g|png|webp)$/i)?.[0]?.toLowerCase();
    if (ext) type = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
  }
  if (!type.startsWith("image/")) {
    await upstream.body.cancel();
    return new Response(null, { status: 404 });
  }

  // Resized variants have their own cache entry; signed retailer URLs can expire,
  // so the edge copy still has a bounded life.
  const headers: Record<string, string> = {
    "Cache-Control": targetWidth
      ? "public, max-age=604800, stale-while-revalidate=604800"
      : "public, max-age=86400, stale-while-revalidate=604800",
    "Vercel-CDN-Cache-Control": targetWidth
      ? "public, max-age=2592000, stale-while-revalidate=604800"
      : "public, max-age=604800, stale-while-revalidate=604800",
    "X-Content-Type-Options": "nosniff",
  };

  if (!targetWidth || type === "image/svg+xml" || type === "image/gif") {
    return new Response(upstream.body, { headers: { ...headers, "Content-Type": type } });
  }

  try {
    // Sharp 0.35 must resolve through its exports, not Next 15's legacy lib/index.js alias.
    const { default: sharp } = await import(/* webpackIgnore: true */ "sharp");
    const original = Buffer.from(await upstream.arrayBuffer());
    const resized = await sharp(original)
      .rotate()
      .resize({ width: targetWidth, withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer();
    return new Response(new Uint8Array(resized), {
      headers: { ...headers, "Content-Type": "image/webp", "Content-Length": String(resized.length) },
    });
  } catch {
    // A source sharp cannot decode still serves at its original size.
    const original = await fetch(url, { headers: { "User-Agent": UA, Accept: "image/*" }, signal: AbortSignal.timeout(10_000), cache: "no-store" }).catch(() => null);
    if (!original?.ok || !original.body) return new Response(null, { status: 404 });
    return new Response(original.body, { headers: { ...headers, "Content-Type": type } });
  }
}
