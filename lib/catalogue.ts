/**
 * The public catalogue, published to object storage after each scan. The build,
 * pages and search read this file, so only a scan has to read prices from Postgres.
 */
import { unstable_cache } from "next/cache";
import { gunzipSync, gzipSync } from "node:zlib";
import { loadLiveItems, withSeedItems, type Item, type Obs } from "./data";
import { objectStore, StoreConflictError } from "./object-store";

export const CATALOGUE_TAG = "catalogue";
const KEY = "catalogue/items-v1.json.gz";

/** `items` holds database rows only; seed fallbacks are added on read. */
export type Snapshot = { savedAt: number; items: Item[] };

// Daily checks mostly repeat the same shop, URLs and price. Store only what changed
// since the previous check: whole rows outgrow server memory within months.
function pack(history: Obs[]) {
  let previous: Record<string, unknown> = {};
  return history.map(observation => {
    const current: Record<string, unknown> = { ...observation };
    const changes: Record<string, unknown> = {};
    for (const key of new Set([...Object.keys(previous), ...Object.keys(current)])) {
      const value = current[key] ?? null;
      if (value !== (previous[key] ?? null)) changes[key] = value;
    }
    previous = current;
    return changes;
  });
}

function unpack(changes: Record<string, unknown>[]): Obs[] {
  let previous: Record<string, unknown> = {};
  return changes.map(change => {
    previous = { ...previous, ...change };
    for (const key in change) if (change[key] === null) delete previous[key];
    return previous as Obs;
  });
}

export const encodeSnapshot = ({ savedAt, items }: Snapshot) =>
  gzipSync(JSON.stringify({ savedAt, items: items.map(item => ({ ...item, history: pack(item.history) })) }));

export function decodeSnapshot(bytes: Uint8Array): Snapshot {
  const snapshot = JSON.parse(gunzipSync(bytes).toString("utf8"));
  if (!Number.isFinite(snapshot.savedAt) || !Array.isArray(snapshot.items) || !snapshot.items.length) {
    throw new Error("Invalid catalogue snapshot");
  }
  for (const item of snapshot.items) item.history = unpack(item.history);
  return snapshot;
}

export async function downloadSnapshot(): Promise<Snapshot | null> {
  const bytes = await objectStore()?.read(KEY);
  return bytes ? decodeSnapshot(bytes) : null;
}

const MISSING = "No published catalogue";

// Cleared by refreshSite for every instance, so a warm one can't rebuild a page
// from yesterday's copy. Throws when missing: a null would stay cached.
const cachedVersion = unstable_cache(async () => {
  const version = await objectStore()?.version(KEY);
  if (!version) throw new Error(MISSING);
  return version;
}, ["catalogue-version"], { tags: [CATALOGUE_TAG], revalidate: 86400 });

type Published = { items: Item[]; byId: Map<number, Item> };
let loaded: { version: string; data: Promise<Published> } | undefined;

/** The published catalogue, or null when there isn't one and callers should use the database. */
export async function publishedCatalogue(): Promise<Published | null> {
  if (!objectStore()) return null;
  let version: string;
  try {
    version = await cachedVersion();
  } catch (error) {
    if (error instanceof Error && error.message === MISSING) return null;
    throw error;
  }
  if (loaded?.version === version) return loaded.data;
  const data = downloadSnapshot().then(snapshot => {
    if (!snapshot) throw new Error("Published catalogue disappeared");
    return indexItems(snapshot);
  });
  const entry = { version, data };
  loaded = entry;
  data.catch(() => { if (loaded === entry) loaded = undefined; });
  return data;
}

export function indexItems(snapshot: Snapshot): Published {
  const items = withSeedItems(snapshot.items);
  return { items, byId: new Map(items.map(item => [item.id, item])) };
}

/**
 * Writes a new snapshot, reading only observations added since the last one.
 * `full` re-reads all history, for edits to existing rows.
 */
export async function publishCatalogue({ full = false } = {}): Promise<void> {
  const store = objectStore();
  if (!store?.writable) return;
  for (let attempt = 1; ; attempt++) {
    const version = await store.version(KEY);
    const previous = full || !version ? null : await downloadSnapshot();
    const savedAt = Date.now();
    const items = await loadLiveItems(previous ?? undefined);
    if (!items.length) throw new Error("Refusing to publish an empty catalogue");
    try {
      return await store.write(KEY, encodeSnapshot({ savedAt, items }), version);
    } catch (error) {
      // The two scan shards can finish together; redo the merge so neither loses prices.
      if (!(error instanceof StoreConflictError) || attempt === 3) throw error;
    }
  }
}
