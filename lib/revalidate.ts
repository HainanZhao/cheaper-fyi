import { invalidateSearchIndex } from "./search";
import { revalidatePath } from "next/cache";

// Every page reads the same price data, so drop the whole cached site at once.
export function refreshSite() {
  invalidateSearchIndex();
  revalidatePath("/", "layout");
}
