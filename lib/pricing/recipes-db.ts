/**
 * Database-backed readers and sources. This is the part that lets a shop or a
 * source be added, tested and rolled back from the API instead of a deploy.
 */
import { query } from "../db";
import type { SourceConfig } from "./check";
import type { Recipe } from "./recipe";
import { setRecipes, type StoredRecipe } from "./recipe-registry";

type RecipeRow = { key: string; version: number; recipe: Recipe };

export async function loadReaders(): Promise<StoredRecipe[]> {
  const rows = await query<RecipeRow>("SELECT key, version, recipe FROM readers WHERE enabled ORDER BY key, version DESC");
  return rows.map((row) => ({ key: row.key, version: row.version, recipe: { ...row.recipe, key: row.key } }));
}

/** Loads the enabled readers into the process-wide registry used by checkSource. */
export async function refreshRecipeRegistry(): Promise<StoredRecipe[]> {
  const readers = await loadReaders();
  setRecipes(readers);
  return readers;
}

export async function latestRecipeVersion(key: string): Promise<number> {
  const [row] = await query<{ version: number }>("SELECT COALESCE(MAX(version), 0) AS version FROM readers WHERE key = $1", [key]);
  return row?.version ?? 0;
}

/** Stores a new version. Older versions stay for rollback and for pinned sources. */
export async function saveRecipe(recipe: Recipe, note?: string): Promise<number> {
  const [row] = await query<{ version: number }>(
    `INSERT INTO readers (key, version, recipe, enabled, note)
     VALUES ($1, COALESCE((SELECT MAX(version) + 1 FROM readers WHERE key = $1), 1), $2::jsonb, TRUE, $3)
     RETURNING version`,
    [recipe.key, JSON.stringify(recipe), note ?? recipe.note ?? null],
  );
  return row.version;
}

export async function setRecipeEnabled(key: string, version: number, enabled: boolean): Promise<boolean> {
  const rows = await query<{ version: number }>(
    "UPDATE readers SET enabled = $3 WHERE key = $1 AND version = $2 RETURNING version",
    [key, version, enabled],
  );
  return rows.length > 0;
}

type SourceRow = {
  item_id: number;
  retailer: string;
  url: string;
  search: string | null;
  match: string[];
  exclude: string[] | null;
  scale: string | null;
  per_weight_kg: string | null;
  variant: number | null;
  offer_match: string | null;
  reader: string | null;
  options: Record<string, unknown> | null;
  note: string | null;
};

const num = (v: string | null) => (v === null ? undefined : Number(v));

export async function loadDbSources(): Promise<SourceConfig[]> {
  const rows = await query<SourceRow>(
    `SELECT item_id, retailer, url, search, match, exclude, scale, per_weight_kg, variant, offer_match, reader, options, note
       FROM db_sources WHERE enabled ORDER BY item_id, id`,
  );
  return rows.map((row) => ({
    itemId: row.item_id,
    retailer: row.retailer,
    url: row.url,
    search: row.search ?? undefined,
    match: row.match,
    exclude: row.exclude ?? undefined,
    scale: num(row.scale),
    perWeightKg: num(row.per_weight_kg),
    variant: row.variant ?? undefined,
    offerMatch: row.offer_match ?? undefined,
    reader: row.reader ?? undefined,
    ...(row.options ?? {}),
    note: row.note ?? undefined,
  }));
}

export type NewDbSource = Omit<SourceConfig, "itemId"> & { itemId: number; enabled?: boolean; options?: Record<string, unknown> };

export async function addDbSource(src: NewDbSource): Promise<void> {
  await query(
    `INSERT INTO db_sources
       (item_id, retailer, url, search, match, exclude, scale, per_weight_kg, variant, offer_match, reader, enabled, note, options)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     ON CONFLICT (item_id, url) DO UPDATE SET
       retailer = EXCLUDED.retailer, search = EXCLUDED.search, match = EXCLUDED.match,
       exclude = EXCLUDED.exclude, scale = EXCLUDED.scale, per_weight_kg = EXCLUDED.per_weight_kg,
       variant = EXCLUDED.variant, offer_match = EXCLUDED.offer_match, reader = EXCLUDED.reader,
       enabled = EXCLUDED.enabled, note = EXCLUDED.note, options = EXCLUDED.options`,
    [
      src.itemId, src.retailer, src.url ?? "", src.search ?? null, src.match, src.exclude ?? null,
      src.scale ?? null, src.perWeightKg ?? null, src.variant ?? null, src.offerMatch ?? null,
      src.reader ?? null, src.enabled ?? true, src.note ?? null, src.options ? JSON.stringify(src.options) : null,
    ],
  );
}

type NewItem = { name: string; category: string; unit: string; group: "core" | "durables" | "optional"; switchable?: "switchable" | "fixed" };

/** Creates a catalogue item for a DB source, taking the next discovered-item id. */
export async function createItem(item: NewItem): Promise<number> {
  const [row] = await query<{ id: number }>(
    `INSERT INTO items (id, name, category, unit, grp, switchable)
     VALUES (nextval('discovered_item_id_seq'), $1, $2, $3, $4, $5) RETURNING id`,
    [item.name, item.category, item.unit, item.group, item.switchable ?? "switchable"],
  );
  return row.id;
}
