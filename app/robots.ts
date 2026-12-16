import type { MetadataRoute } from "next";
import { siteUrl } from "../lib/email";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/account", "/unsubscribe", "/emails/"] },
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
