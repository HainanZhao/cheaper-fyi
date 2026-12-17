/** One site on two domains: only the name, logo and links in emails differ. */
export type Brand = "cheaper" | "pricedrop";

const PRICEDROP_URL = "https://www.pricedrop.fyi";

export const brandName = (brand: Brand) => `${brand}.fyi`;

/**
 * Canonical public origin for links in emails and previews. Hosting sets
 * NEXT_PUBLIC_SITE_URL; the fallback keeps local and stray deployments pointing
 * at the real site rather than a preview alias.
 */
export function siteUrl(brand: Brand = "cheaper"): string {
  return brand === "pricedrop" ? PRICEDROP_URL : (process.env.NEXT_PUBLIC_SITE_URL || "https://www.cheaper.fyi").replace(/\/$/, "");
}

/** Only ever picks a known brand, so a forged Host header can't put another site's links in an email. */
export function requestBrand(req: Request): Brand {
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? new URL(req.url).host).toLowerCase();
  return /^(?:www\.)?pricedrop\.fyi(?::\d+)?$/.test(host) ? "pricedrop" : "cheaper";
}

/** Rows saved before the column existed, or hand-edited ones, fall back to the main name. */
export const asBrand = (value: unknown): Brand => (value === "pricedrop" ? "pricedrop" : "cheaper");
