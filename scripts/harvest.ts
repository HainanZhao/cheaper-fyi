/**
 * Harvest candidate items from FairPrice listing pages for bulk import.
 *
 * `npm run harvest -- --out=/tmp/candidates.jsonl [--feeds=food,household]`
 *
 * Reads each search page once, keeps in-stock SGD products, cleans the name,
 * derives a size unit and two match words, and writes one JSON object per line
 * ready for POST /api/sources/bulk. It does not touch the database.
 */
import { writeFileSync } from "node:fs";
import { searchFairPrice } from "../lib/pricing/check";
import type { Group } from "../lib/data";

type Feed = { search: string; category: string; group: Group; kind: string; take?: number };

const FEEDS: Feed[] = [
  // Fresh food
  { kind: "fresh", search: "fresh milk 1l", category: "Food", group: "core" },
  { kind: "fresh", search: "eggs 30", category: "Food", group: "core" },
  { kind: "fresh", search: "white bread loaf", category: "Food", group: "core" },
  { kind: "fresh", search: "wholemeal bread", category: "Food", group: "core" },
  { kind: "fresh", search: "chicken breast 1kg", category: "Food", group: "core" },
  { kind: "fresh", search: "whole chicken", category: "Food", group: "core" },
  { kind: "fresh", search: "pork minced 500g", category: "Food", group: "core" },
  { kind: "fresh", search: "beef minced 500g", category: "Food", group: "core" },
  { kind: "fresh", search: "salmon fillet", category: "Food", group: "core" },
  { kind: "fresh", search: "prawns 1kg", category: "Food", group: "core" },
  { kind: "fresh", search: "tofu", category: "Food", group: "core" },
  { kind: "fresh", search: "spinach 300g", category: "Food", group: "core" },
  { kind: "fresh", search: "kai lan", category: "Food", group: "core" },
  { kind: "fresh", search: "tomatoes 500g", category: "Food", group: "core" },
  { kind: "fresh", search: "potatoes 1kg", category: "Food", group: "core" },
  { kind: "fresh", search: "onions 1kg", category: "Food", group: "core" },
  { kind: "fresh", search: "carrots 1kg", category: "Food", group: "core" },
  { kind: "fresh", search: "bananas 1kg", category: "Food", group: "core" },
  { kind: "fresh", search: "apples 1kg", category: "Food", group: "core" },
  { kind: "fresh", search: "oranges 1kg", category: "Food", group: "core" },
  { kind: "fresh", search: "strawberries 250g", category: "Food", group: "core" },
  { kind: "fresh", search: "grapes 500g", category: "Food", group: "core" },
  { kind: "fresh", search: "broccoli 300g", category: "Food", group: "core" },
  { kind: "fresh", search: "mushrooms 200g", category: "Food", group: "core" },
  // Pantry
  { kind: "pantry", search: "rice 5kg", category: "Food", group: "core" },
  { kind: "pantry", search: "rice 10kg", category: "Food", group: "core" },
  { kind: "pantry", search: "cooking oil 2l", category: "Food", group: "core" },
  { kind: "pantry", search: "instant noodles", category: "Food", group: "core" },
  { kind: "pantry", search: "pasta 500g", category: "Food", group: "core" },
  { kind: "pantry", search: "baked beans", category: "Food", group: "core" },
  { kind: "pantry", search: "oyster sauce", category: "Food", group: "core" },
  { kind: "pantry", search: "jam 500g", category: "Food", group: "core" },
  { kind: "pantry", search: "honey 500g", category: "Food", group: "core" },
  { kind: "pantry", search: "oats 1kg", category: "Food", group: "core" },
  { kind: "pantry", search: "cereal 500g", category: "Food", group: "core" },
  { kind: "pantry", search: "coffee 200g", category: "Food", group: "core" },
  { kind: "pantry", search: "tea bags 100", category: "Food", group: "core" },
  { kind: "pantry", search: "sugar 2kg", category: "Food", group: "core" },
  { kind: "pantry", search: "salt 1kg", category: "Food", group: "core" },
  { kind: "pantry", search: "flour 1kg", category: "Food", group: "core" },
  // Chilled
  { kind: "chilled", search: "yogurt 500g", category: "Food", group: "core" },
  { kind: "chilled", search: "cheese 250g", category: "Food", group: "core" },
  { kind: "chilled", search: "butter 250g", category: "Food", group: "core" },
  { kind: "chilled", search: "margarine 500g", category: "Food", group: "core" },
  { kind: "chilled", search: "fresh milk 2l", category: "Food", group: "core" },
  // Frozen
  { kind: "frozen", search: "frozen pizza", category: "Food", group: "core" },
  { kind: "frozen", search: "ice cream 1l", category: "Food", group: "optional" },
  { kind: "frozen", search: "frozen fries", category: "Food", group: "core" },
  { kind: "frozen", search: "frozen fish fillet", category: "Food", group: "core" },
  // Household
  { kind: "household", search: "laundry detergent 3kg", category: "Household Durables & Services", group: "core" },
  { kind: "household", search: "dishwashing liquid", category: "Household Durables & Services", group: "core" },
  { kind: "household", search: "floor cleaner 2l", category: "Household Durables & Services", group: "core" },
  { kind: "household", search: "toilet paper 20 rolls", category: "Household Durables & Services", group: "core" },
  { kind: "household", search: "facial tissue 5 box", category: "Household Durables & Services", group: "core" },
  { kind: "household", search: "kitchen towel", category: "Household Durables & Services", group: "core" },
  { kind: "household", search: "garbage bags", category: "Household Durables & Services", group: "core" },
  { kind: "household", search: "bleach 1l", category: "Household Durables & Services", group: "core" },
  { kind: "household", search: "fabric softener", category: "Household Durables & Services", group: "core" },
  // Personal care
  { kind: "care", search: "shampoo 650ml", category: "Miscellaneous Goods & Services", group: "core" },
  { kind: "care", search: "toothpaste 100g", category: "Health", group: "core" },
  { kind: "care", search: "bath soap", category: "Miscellaneous Goods & Services", group: "core" },
  { kind: "care", search: "body wash 1l", category: "Miscellaneous Goods & Services", group: "core" },
  { kind: "care", search: "deodorant", category: "Miscellaneous Goods & Services", group: "core" },
  { kind: "care", search: "razor blades", category: "Miscellaneous Goods & Services", group: "core" },
  { kind: "care", search: "sanitary pads", category: "Health", group: "core" },
  { kind: "care", search: "baby diapers", category: "Miscellaneous Goods & Services", group: "optional" },
  { kind: "care", search: "baby formula 900g", category: "Food", group: "optional" },
  // Drinks and snacks
  { kind: "drinks", search: "bottled water 24", category: "Food", group: "core" },
  { kind: "drinks", search: "soft drink 24", category: "Food", group: "core" },
  { kind: "drinks", search: "100plus 24", category: "Food", group: "core" },
  { kind: "drinks", search: "beer 24", category: "Beer", group: "optional" },
  { kind: "snacks", search: "potato chips", category: "Food", group: "optional" },
  { kind: "snacks", search: "chocolate bar", category: "Food", group: "optional" },
  // Pet
  { kind: "pet", search: "cat food 1kg", category: "Pet supplies", group: "optional" },
  // Electronics and small appliances (FairPrice sells these as household durables)

  { kind: "electronics", search: "air fryer", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "rice cooker", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "electric kettle", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "toaster", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "blender", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "stand fan", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "vacuum cleaner", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "steam iron", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "microwave oven", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "induction cooker", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "coffee machine", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "electric toothbrush", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "hair dryer", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "headphones", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "bluetooth speaker", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "power bank", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "smart watch", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "smart tv", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "led tv", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "laptop", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "tablet", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "printer", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "keyboard", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "mouse", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "monitor", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "router", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "external hard drive", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "usb cable", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "extension socket", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "led bulb", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "rechargeable battery", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "webcam", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "philips airfryer", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "mayer air fryer", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "cosori air fryer", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "ninja air fryer", category: "Electronics", group: "durables" },
  { kind: "electronics", search: "airfryer 5l", category: "Electronics", group: "durables" },

  { kind: "pet", search: "cat litter", category: "Pet supplies", group: "optional" },
];

const STOP = new Set(["fresh", "pure", "original", "new", "value", "pack", "family", "premium", "fairprice", "selected", "singapore", "quality", "frozen", "chilled", "bundle"]);

const SIZE = /(\d+(?:\.\d+)?)\s*(kg|g|ml|l|cl)\b/i;
const MULTI = /(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*(kg|g|ml|l|cl)\b/i;
const TAG = /^\[[^\]]+\]\s*/;

export function cleanName(raw: string): string {
  return raw.replace(TAG, "").replace(/\s+/g, " ").trim();
}

export function sizeOf(name: string): string | undefined {
  const multi = name.match(MULTI);
  if (multi) return `${multi[1]} x ${multi[2]}${multi[3].toLowerCase()}`;
  const one = name.match(SIZE);
  return one ? `${one[1]}${one[2].toLowerCase()}` : undefined;
}

const words = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9.\s-]/g, " ").split(/\s+/).filter(Boolean);

/** Two stable words: the first brand-like token and the pack size when present. */
export function matchWords(name: string, size?: string): string[] {
  const tokens = words(name).filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));
  const brand = tokens[0];
  const out = brand ? [brand] : [];
  const noun = tokens.find((w) => w !== brand && w.length >= 4 && !SIZE.test(w));
  if (noun) out.push(noun);
  if (size) out.push(size.replace(/\s+/g, "").toLowerCase());
  return [...new Set(out)];
}

async function main() {
  const args = process.argv.slice(2);
  const out = args.find((a) => a.startsWith("--out="))?.slice(6) ?? "/tmp/candidates.jsonl";
  const kinds = args.find((a) => a.startsWith("--feeds="))?.slice(8).split(",");
  const feeds = kinds?.length ? FEEDS.filter((f) => kinds.includes(f.kind)) : FEEDS;

  const lines: string[] = [];
  const seen = new Set<string>();
  let failed = 0;

  for (const feed of feeds) {
    let results: Awaited<ReturnType<typeof searchFairPrice>>;
    try {
      results = await searchFairPrice(feed.search);
    } catch (error) {
      failed++;
      console.error(`skip ${feed.search}: ${(error as Error).message}`);
      continue;
    }
    let taken = 0;
    for (const result of results) {
      if (taken >= (feed.take ?? 12)) break;
      const x = result.extracted;
      if (!x.available || !(x.price > 0) || x.currency !== "SGD") continue;
      const slug = result.url.split("/product/")[1];
      if (!slug || seen.has(slug)) continue;
      const name = cleanName(x.name);
      if (name.length < 4) continue;
      // Electronics searches often surface food or accessories; keep the device itself.
      if (feed.kind === "electronics" && /\b(mix|paste|marinade|seasoning|liner|liners|paper|baking|flavou?r|sauce|powder|refill)\b/i.test(name)) continue;
      const size = sizeOf(name);
      const match = matchWords(name, size);
      if (match.length === 0) continue;
      seen.add(slug);
      taken++;
      lines.push(JSON.stringify({
        item: { name, category: feed.category, unit: size ?? "each", group: feed.group },
        retailer: "FairPrice",
        url: result.url,
        match,
        note: `FairPrice ${feed.kind} listing, imported 2026-12-13`,
      }));
    }
    console.error(`${feed.kind} ${feed.search}: ${taken}`);
  }

  writeFileSync(out, lines.join("\n") + (lines.length ? "\n" : ""));
  console.log(`wrote ${lines.length} candidates to ${out} (${failed} feeds failed)`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
