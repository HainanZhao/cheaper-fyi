/**
 * Where the published catalogue lives. Everything host-specific stays in this
 * file: moving hosts means adding one ObjectStore (S3, R2, ...) and choosing it below.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { BlobNotFoundError, BlobPreconditionFailedError, get, head, put } from "@vercel/blob";
import { blobConfigured } from "./blob";

export class StoreConflictError extends Error {}

export interface ObjectStore {
  /** False where this deployment may read the shared file but must not replace it. */
  writable: boolean;
  /** Changes on every write; null when the object does not exist. */
  version(key: string): Promise<string | null>;
  /** Latest bytes, never an older cached copy; null when the object does not exist. */
  read(key: string): Promise<Uint8Array | null>;
  /** Replaces `expected` (null: create). Throws StoreConflictError if someone else wrote first. */
  write(key: string, bytes: Buffer, expected: string | null): Promise<void>;
}

const vercelBlob: ObjectStore = {
  // Previews share the production store.
  get writable() { return process.env.VERCEL_ENV === "production"; },
  version: key => head(key).then(blob => blob.etag, error => {
    if (error instanceof BlobNotFoundError) return null;
    throw error;
  }),
  async read(key) {
    const result = await get(key, { access: "public", useCache: false });
    return result?.stream ? new Uint8Array(await new Response(result.stream).arrayBuffer()) : null;
  },
  async write(key, bytes, expected) {
    try {
      await put(key, bytes, {
        access: "public", contentType: "application/gzip", addRandomSuffix: false,
        ...(expected ? { ifMatch: expected } : { allowOverwrite: false }),
      });
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError) throw new StoreConflictError(error.message);
      throw error;
    }
  },
};

/** For a single server with a persistent disk, and for local testing. */
export function directoryStore(directory: string): ObjectStore {
  const read = (key: string) => readFile(/* turbopackIgnore: true */ join(directory, key)).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  const version = async (key: string) => {
    const bytes = await read(key);
    return bytes && createHash("sha256").update(bytes).digest("hex");
  };
  return {
    writable: true, read, version,
    async write(key, bytes, expected) {
      if (await version(key) !== expected) throw new StoreConflictError(`${key} changed`);
      const file = join(directory, key), temp = `${file}.${randomUUID()}.tmp`;
      await mkdir(dirname(file), { recursive: true });
      await writeFile(temp, bytes);
      await rename(temp, file);
    },
  };
}

/** Null when no storage is configured; callers then read the database. */
export function objectStore(): ObjectStore | null {
  if (process.env.CATALOGUE_DIR) return directoryStore(process.env.CATALOGUE_DIR);
  return blobConfigured() ? vercelBlob : null;
}
