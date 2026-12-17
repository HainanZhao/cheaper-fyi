import { readFileSync } from "node:fs";
import { decodeCatalogue } from "./build-catalogue";
import { loadItem, loadItems, type Item } from "./data";

let catalogue: { items: Item[]; byId: Map<number, Item> } | undefined;

// Next runs multiple prerender workers. Decode once per worker, without
// connecting to Postgres for each product, the home page and sitemap.
function buildCatalogue() {
  const file = process.env.BUILD_CATALOGUE_FILE;
  if (!file) return;
  if (!catalogue) {
    const { items } = decodeCatalogue(readFileSync(/* webpackIgnore: true */ file));
    catalogue = { items, byId: new Map(items.map(item => [item.id, item])) };
  }
  return catalogue;
}

export async function pageItems() {
  return buildCatalogue()?.items ?? loadItems();
}

export async function pageItem(id: number) {
  const build = buildCatalogue();
  return build ? build.byId.get(id) : loadItem(id);
}
