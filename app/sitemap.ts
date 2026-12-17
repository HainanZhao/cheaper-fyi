import { pageItems } from "../lib/page-data";
import type { MetadataRoute } from "next";
import { byPopularity } from "../lib/popularity";
import { isPublicProduct } from "../lib/catalog-photos";
import { siteUrl } from "../lib/email";

export const revalidate = 86400;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // The scan warms the first pages listed here.
  const items = byPopularity((await pageItems()).filter(isPublicProduct));
  return [
    { url: siteUrl() },
    ...items.map(item => ({
      url: `${siteUrl()}/item/${item.id}`,
      lastModified: item.history.at(-1)?.observedAt,
    })),
  ];
}
