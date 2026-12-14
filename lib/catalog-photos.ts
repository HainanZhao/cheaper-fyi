import bundledPhotos from "../data/catalog-photos.json";
import { latestValid, type Item, type Obs } from "./data";

type PhotoStyle = {
  tone?: "neutral" | "oat" | "sage" | "sand";
  title?: string;
  variant?: string;
};

const STYLES: Partial<Record<number, PhotoStyle>> = {
  18: { variant: "EuropAce EFW7801Y" },
  39: { title: "FairPrice Frozen Fresh Mixed Vegetables", variant: "2 × 1 kg packs" },
  75: { tone: "sage" },
  77: { tone: "sand" },
  84: { tone: "neutral", title: "Nike Revolution 8 men's running shoes", variant: "White/Racer Blue/Black · US 9" },
  85: { tone: "oat" },
  88: { variant: "Plus S$1.00 refundable can deposit" },
  89: { variant: "Plus S$0.60 refundable can deposit" },
  91: { variant: "Plus S$2.40 refundable can deposit" },
};

const sources: Partial<Record<number, string | string[]>> = bundledPhotos;

export { PHOTO_SIZES } from "./photo-sizes";

export function catalogPhoto(item: Item, observation: Obs | null | undefined = latestValid(item)) {
  const source = observation?.sourceUrl ?? item.latest?.sourceUrl;
  if (!source) return null;
  const bundledSource = sources[item.id];
  const matchesBundle = Array.isArray(bundledSource) ? bundledSource.includes(source) : bundledSource === source;
  const style = matchesBundle ? STYLES[item.id] : undefined;
  const hash = observation?.imageHash ?? item.history.findLast((h) => h.sourceUrl === source && h.imageHash)?.imageHash;
  const blob = observation?.imageBlobUrl ?? item.history.findLast((h) => h.imageBlobUrl)?.imageBlobUrl;
  if (blob) return { ...style, src: blob };
  const hotlink = observation?.imageSourceUrl ?? item.history.findLast((h) => h.imageSourceUrl)?.imageSourceUrl;
  if (hotlink) return { ...style, src: `/api/photo?u=${encodeURIComponent(hotlink)}` };
  if (hash) return { ...style, src: `/api/product-image/${hash}` };
  return matchesBundle ? { ...style, src: `/catalog/${item.id}.webp` } : null;
}

/** Public listings require a comparable price and a photo tied to its product source. */
export function isPublicProduct(item: Item): boolean {
  const latest = latestValid(item);
  return Boolean(item.latest && latest && Number.isFinite(latest.price) && latest.price > 0 && catalogPhoto(item, latest));
}
