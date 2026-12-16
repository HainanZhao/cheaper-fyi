import type { MetadataRoute } from "next";
import { isPublicProduct } from "../lib/catalog-photos";
import { loadItems } from "../lib/data";
import { siteUrl } from "../lib/email";

export const revalidate = 86400;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const items = (await loadItems()).filter(isPublicProduct);
  return [
    { url: siteUrl() },
    ...items.map(item => ({
      url: `${siteUrl()}/item/${item.id}`,
      lastModified: item.history.at(-1)?.observedAt,
    })),
  ];
}
