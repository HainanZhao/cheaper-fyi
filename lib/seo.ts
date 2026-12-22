import { siteUrl } from "./brand";

/** Absolute URL for paths or relative image routes, always on the canonical host. */
export function absoluteUrl(path: string): string {
  if (/^https?:\/\//.test(path)) return path;
  return new URL(path, siteUrl()).toString();
}

/** JSON-LD payloads serialised safely for a script tag. */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export const SITE_NAME = "cheaper.fyi";
export const SITE_DESCRIPTION =
  "Track prices in Singapore: compare today's price with the last 30 days for groceries, electronics, household essentials, dining and more. See real price drops and price history.";
