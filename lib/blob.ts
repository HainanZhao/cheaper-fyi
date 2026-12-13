/**
 * Product photos live in Postgres (product_images.data) because the scan runs in
 * GitHub Actions where there is no Blob credential. On Vercel we move each one to
 * Blob on first use (or in bulk through /api/images/migrate) and serve it from
 * the Blob CDN; the database row stays as the fallback.
 */
import { put } from "@vercel/blob";

export function blobConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
}

const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function blobPath(hash: string, contentType: string): string | null {
  const ext = EXT[contentType];
  return ext && /^[a-f\d]{64}$/.test(hash) ? `images/${hash}.${ext}` : null;
}

/** Uploads one image and returns its public URL, or null when Blob is off or the upload fails. */
export async function uploadProductImage(hash: string, data: Buffer | Uint8Array, contentType: string): Promise<string | null> {
  if (!blobConfigured()) return null;
  const pathname = blobPath(hash, contentType);
  if (!pathname) return null;
  try {
    const { url } = await put(pathname, Buffer.from(data), {
      access: "public",
      contentType,
      // The path is the content hash, so an existing object is byte-identical.
      addRandomSuffix: false,
      allowOverwrite: true,
      cacheControlMaxAge: 60 * 60 * 24 * 365,
    });
    return url;
  } catch (error) {
    console.error(`Blob upload failed for ${hash}: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}
