/**
 * In-memory index of the recipe readers enabled in the database. The scan loads it
 * once per run; sources refer to a reader as "key" (newest enabled version) or
 * "key@version" (pinned, so an upgrade is deliberate).
 */
import type { Recipe } from "./recipe";

export type StoredRecipe = { key: string; version: number; recipe: Recipe };

let byKey = new Map<string, StoredRecipe[]>();

export function setRecipes(list: StoredRecipe[]) {
  const next = new Map<string, StoredRecipe[]>();
  for (const item of list) {
    const versions = next.get(item.key) ?? [];
    versions.push(item);
    next.set(item.key, versions);
  }
  for (const versions of next.values()) versions.sort((a, b) => b.version - a.version);
  byKey = next;
}

export function clearRecipes() {
  byKey = new Map();
}

export function findRecipe(ref: string): StoredRecipe | null {
  const [key, version] = ref.split("@");
  const versions = byKey.get(key);
  if (!versions?.length) return null;
  if (version === undefined) return versions[0];
  const n = Number(version);
  return versions.find((r) => r.version === n) ?? null;
}

/** A recipe's hosts are an explicit operator decision, so they can stand in for the built-in retailer list. */
export function readerAllowsHost(ref: string | undefined, hostname: string): boolean {
  if (!ref) return false;
  const found = findRecipe(ref);
  if (!found) return false;
  const host = hostname.toLowerCase().replace(/^www\./, "");
  return found.recipe.hosts.some((h) => host === h || host.endsWith(`.${h}`));
}

export function listRecipes(): { key: string; version: number; hosts: string[]; format: string }[] {
  return Array.from(byKey.values()).flatMap((versions) =>
    versions.map(({ key, version, recipe }) => ({ key, version, hosts: recipe.hosts, format: recipe.format })),
  );
}
