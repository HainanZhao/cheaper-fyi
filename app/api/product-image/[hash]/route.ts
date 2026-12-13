import { hasDb, query } from "../../../../lib/db";
import { blobConfigured, uploadProductImage } from "../../../../lib/blob";

export async function GET(_req: Request, { params }: { params: Promise<{ hash: string }> }) {
  const { hash } = await params;
  if (!hasDb() || !/^[a-f\d]{64}$/.test(hash)) return new Response(null, { status: 404 });
  const [image] = await query<{ data: Buffer | null; content_type: string; blob_url: string | null }>(
    "SELECT data, content_type, blob_url FROM product_images WHERE hash = $1", [hash],
  ).catch((error: unknown) => {
    // An existing deployment may receive image requests before its first updated scan.
    if (error instanceof Error && "code" in error && error.code === "42P01") return [];
    throw error;
  });
  if (!image) return new Response(null, { status: 404 });

  // The hash is its content, so the Blob URL can be cached forever.
  let blobUrl = image.blob_url;
  if (!blobUrl && image.data && blobConfigured()) {
    blobUrl = await uploadProductImage(hash, image.data, image.content_type);
    if (blobUrl) {
      // The bytes are redundant once Blob has them; keep only the pointer.
      await query("UPDATE product_images SET blob_url = $2, data = NULL WHERE hash = $1", [hash, blobUrl]).catch(() => undefined);
    }
  }
  if (blobUrl) {
    return new Response(null, {
      status: 308,
      headers: {
        Location: blobUrl,
        "Cache-Control": "public, max-age=31536000, immutable",
        "Vercel-CDN-Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  if (!image.data) return new Response(null, { status: 404 });

  return new Response(new Uint8Array(image.data), {
    headers: {
      "Content-Type": image.content_type,
      "Content-Length": String(image.data.length),
      // The hash is the content, so this can never go stale. Browsers cache it;
      // the explicit CDN headers matter because Next strips s-maxage from dynamic
      // route handlers, which left every image as a cold function + DB read.
      "Cache-Control": "public, max-age=31536000, immutable",
      "CDN-Cache-Control": "public, max-age=31536000, immutable",
      "Vercel-CDN-Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
