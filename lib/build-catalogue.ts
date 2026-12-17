import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { isPublicProduct } from "./catalog-photos";
import type { Item } from "./data";

const MAX_AGE = 24 * 60 * 60_000;

type Snapshot = { savedAt: number; items: Item[] };

export function decodeCatalogue(bytes: Buffer): Snapshot {
  const snapshot: Snapshot = JSON.parse(gunzipSync(bytes).toString("utf8"));
  if (!Number.isFinite(snapshot.savedAt) || !Array.isArray(snapshot.items) ||
      !snapshot.items.length || !snapshot.items.every(isPublicProduct)) {
    throw new Error("Invalid public catalogue cache");
  }
  return snapshot;
}

// Only cache public product data. Separate databases and deployment environments
// must never reuse each other's prices, even when Vercel restores a branch cache.
export async function prepareCatalogue(directory: string, database: string, load: () => Promise<Item[]>) {
  const key = createHash("sha256").update(database).digest("hex");
  const file = join(directory, `public-items-v1-${key}.gz`);
  let items: Item[];
  try {
    items = (await load()).filter(isPublicProduct);
  } catch (error) {
    const { code, syscall } = error as NodeJS.ErrnoException;
    const unavailable = ["53000", "53300", "57P03", "ECONNREFUSED", "ETIMEDOUT", "ECONNRESET"].includes(code ?? "");
    if (!unavailable && !(syscall === "connect" && code === "ENOENT")) throw error;
    const previous = await readFile(file).then(decodeCatalogue).catch(() => null);
    if (!previous || Date.now() - previous.savedAt > MAX_AGE || previous.savedAt > Date.now()) {
      console.error("Database unavailable and no recent public catalogue cached. Keeping the previous deployment.");
      throw error;
    }
    console.warn(`Database unavailable (${code}). Building from the public catalogue saved ${new Date(previous.savedAt).toISOString()}.`);
    return file;
  }
  if (!items.length) throw new Error("Refusing to publish an empty catalogue");
  await mkdir(directory, { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, gzipSync(JSON.stringify({ savedAt: Date.now(), items })));
  await rename(temp, file);
  console.log(`Prepared ${items.length} products for static generation.`);
  return file;
}
