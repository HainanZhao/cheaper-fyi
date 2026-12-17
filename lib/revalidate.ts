import { revalidatePath, revalidateTag } from "next/cache";
import { CATALOGUE_TAG, publishCatalogue } from "./catalogue";
import { invalidateSearchIndex } from "./search";

// Publish first: pages rebuilt after the cache is cleared must see the new prices.
export async function refreshSite(options?: { full?: boolean }) {
  await publishCatalogue(options);
  invalidateSearchIndex();
  revalidateTag(CATALOGUE_TAG);
  revalidatePath("/", "layout");
}
