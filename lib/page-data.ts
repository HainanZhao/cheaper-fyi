import { readFileSync } from "node:fs";
import { decodeSnapshot, indexItems, publishedCatalogue } from "./catalogue";
import { loadItem, loadItems } from "./data";

let build: ReturnType<typeof indexItems> | undefined;

// Next runs multiple prerender workers. Each decodes the build's file once.
function buildCatalogue() {
  const file = process.env.BUILD_CATALOGUE_FILE;
  if (!file) return;
  return build ??= indexItems(decodeSnapshot(readFileSync(/* webpackIgnore: true */ file)));
}

export async function pageItems() {
  const catalogue = buildCatalogue() ?? await publishedCatalogue();
  return catalogue?.items ?? loadItems();
}

export async function pageItem(id: number) {
  const catalogue = buildCatalogue() ?? await publishedCatalogue();
  return catalogue ? catalogue.byId.get(id) : loadItem(id);
}
