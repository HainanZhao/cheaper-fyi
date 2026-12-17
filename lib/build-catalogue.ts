import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { encodeSnapshot, type Snapshot } from "./catalogue";

/**
 * Saves one catalogue for all prerender workers. Postgres is read only when
 * nothing has been published yet, or storage can't be reached.
 */
export async function prepareCatalogue(
  file: string,
  published: () => Promise<Snapshot | null>,
  database: () => Promise<Snapshot>,
) {
  let snapshot = await published().catch(error => {
    console.warn(`Published catalogue unavailable: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  });
  const source = snapshot ? "published catalogue" : "database";
  snapshot ??= await database();
  if (!snapshot.items.length) throw new Error("Refusing to build from an empty catalogue");
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, encodeSnapshot(snapshot));
  console.log(`Prepared ${snapshot.items.length} products from the ${source}, saved ${new Date(snapshot.savedAt).toISOString()}.`);
}
