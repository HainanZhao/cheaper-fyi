import { createHash } from "node:crypto";

const MAX_BYTES = 2 * 1024 * 1024;
const MEDIA_HOSTS: Record<string, string[]> = {
  "www.fairprice.com.sg": ["media.nedigital.sg"],
  "www.ikea.com": ["www.ikea.com"],
  "megadiscountstore.com.sg": ["cdn.shopify.com", "megadiscountstore.com.sg"],
  "www.nike.com": ["static.nike.com"],
  "www.decathlon.sg": ["contents.mediadecathlon.com"],
  "www.samsung.com": ["images.samsung.com"],
  "www.amazon.sg": ["m.media-amazon.com"],
  "www.temu.com": ["img.kwcdn.com"],
  "www.gaincity.com": ["www.gaincity.com", "static.gaincity.com"],
  "www.each-a-cup.com": ["www.each-a-cup.com"],
  "www.bestdenki.com.sg": ["cdn.bestdenki.com.sg"],
  "shengsiong.com.sg": ["ssecomm.s3.ap-southeast-1.amazonaws.com"],
  "www.lazada.sg": ["sg-live-01.slatic.net", "sg-live-02.slatic.net", "sg-test-11.slatic.net", "filebroker-cdn.lazada.sg", "laz-img-sg.alicdn.com"],
  "yuehwa.com.sg": ["cdn.shopify.com"],
};

export function productImageUrl(pageUrl: string, image: string): string | null {
  try {
    const page = new URL(pageUrl);
    const url = new URL(image, page);
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
      !MEDIA_HOSTS[page.hostname]?.includes(url.hostname)) return null;
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

const SIGNATURES: Record<string, (data: Buffer) => boolean> = {
  "image/jpeg": (data) => data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
  "image/png": (data) => data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  "image/webp": (data) => data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP",
};

export async function downloadProductImage(url: string) {
  const res = await fetch(url, {
    headers: { Accept: "image/jpeg,image/png,image/webp" },
    redirect: "error",
    signal: AbortSignal.timeout(8_000),
  });
  const type = res.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  const valid = Object.hasOwn(SIGNATURES, type) ? SIGNATURES[type] : undefined;
  if (!res.ok || !res.body || !valid || Number(res.headers.get("content-length")) > MAX_BYTES) {
    await res.body?.cancel();
    throw new Error(`Image unavailable or unsupported (HTTP ${res.status}, ${type || "unknown type"})`);
  }
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  const reader = res.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BYTES) {
        await reader.cancel();
        throw new Error("Image exceeds 2 MiB");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const data = Buffer.concat(chunks, bytes);
  if (!valid(data)) throw new Error("Image data does not match its content type");
  return { hash: createHash("sha256").update(data).digest("hex"), type, data };
}
