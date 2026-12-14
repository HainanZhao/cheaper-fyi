/**
 * Walk FairPrice's category tree and emit candidates for POST /api/sources/bulk.
 *
 * `npm run harvest:categories -- --out=/tmp/categories.jsonl [--pages=200]`
 *
 * Category pages are fixed sets (no server pagination), so breadth comes from
 * following subcategory and brand links. Each page exposes ~20-40 products with
 * name, slug, price and stock in the embedded Next data.
 */
import { writeFileSync } from "node:fs";
import { load } from "cheerio";

const ORIGIN = "https://www.fairprice.com.sg";
const UA = "Mozilla/5.0 (compatible; cheaper.fyi price checker; +https://cheaper.fyi)";
const SEEDS = [
  "/category/household",
  "/category/baby-child-toys",
  "/category/sweet-treats-and-indulgence",
  "/category/protein-builders",
  "/category/dairy-chilled-eggs",
  "/category/fresh-produce",
  "/category/meat-seafood",
  "/category/frozen",
  "/category/bakery",
  "/category/beverages",
  "/category/snacks",
  "/category/personal-care",
  "/category/health-wellness",
  "/category/pet-supplies",
  "/category/rice-noodles-cooking-essentials",
  "/category/food-cupboard",
];

type Group = "core" | "durables" | "optional";

function mapCategory(slug: string): { category: string; group: Group } {
  const s = slug.toLowerCase();
  if (/electronic|appliance|tv|audio|computer|laptop|mobile|phone|camera|gaming|headphone|speaker/.test(s)) return { category: "Electronics", group: "durables" };
  if (/household|cleaning|laundry|kitchen|bedding|home-needs|bath|storage/.test(s)) return { category: "Household Durables & Services", group: "core" };
  if (/baby|kids|toys|child/.test(s)) return { category: "Miscellaneous Goods & Services", group: "optional" };
  if (/pet/.test(s)) return { category: "Pet supplies", group: "optional" };
  if (/health|pharmacy|personal-care|beauty|oral|vitamin/.test(s)) return { category: "Health", group: "core" };
  if (/beer|wine|liquor/.test(s)) return { category: "Beer", group: "optional" };
  if (/snack|sweet|chocolate|biscuit|ice-cream|indulgence/.test(s)) return { category: "Food", group: "optional" };
  return { category: "Food", group: "core" };
}

type Product = { name: string; slug: string; price: number; available: boolean };

function productsFrom(html: string): Product[] {
  const $ = load(html);
  const text = $("script#__NEXT_DATA__").text();
  if (!text) return [];
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  const out: Product[] = [];
  const walk = (n: unknown) => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (!n || typeof n !== "object") return;
    const o = n as Record<string, unknown>;
    if ("storeSpecificData" in o && typeof o.name === "string" && typeof o.slug === "string") {
      const ssd = o.storeSpecificData as Record<string, unknown> | undefined;
      const price = Number(ssd?.price ?? o.final_price ?? NaN);
      if (Number.isFinite(price) && price > 0) {
        out.push({ name: o.name, slug: o.slug, price, available: o.has_stock !== false });
      }
      return;
    }
    Object.values(o).forEach(walk);
  };
  walk(data);
  return out;
}

const SIZE = /(\d+(?:\.\d+)?)\s*(kg|g|ml|l|cl)\b/i;
const MULTI = /(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*(kg|g|ml|l|cl)\b/i;
const STOP = new Set(["fresh", "pure", "original", "new", "value", "pack", "family", "premium", "fairprice", "singapore", "quality", "frozen", "chilled", "bundle"]);

const sizeOf = (name: string) => {
  const multi = name.match(MULTI);
  if (multi) return `${multi[1]} x ${multi[2]}${multi[3].toLowerCase()}`;
  const one = name.match(SIZE);
  return one ? `${one[1]}${one[2].toLowerCase()}` : undefined;
};

function matchWords(name: string, size?: string): string[] {
  const tokens = name.toLowerCase().replace(/[^a-z0-9.\s-]/g, " ").split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));
  const out: string[] = [];
  if (tokens[0]) out.push(tokens[0]);
  const noun = tokens.find((w) => w !== tokens[0] && w.length >= 4 && !SIZE.test(w));
  if (noun) out.push(noun);
  if (size) out.push(size.replace(/\s+/g, "").toLowerCase());
  return [...new Set(out)];
}

async function main() {
  const args = process.argv.slice(2);
  const out = args.find((a) => a.startsWith("--out="))?.slice(6) ?? "/tmp/categories.jsonl";
  const maxPages = Number(args.find((a) => a.startsWith("--pages="))?.slice(8) ?? 200);

  const queue = [...SEEDS];
  const seenPaths = new Set<string>();
  const seenSlugs = new Set<string>();
  const lines: string[] = [];
  let pages = 0;

  while (queue.length && pages < maxPages) {
    const path = queue.shift()!;
    if (seenPaths.has(path)) continue;
    seenPaths.add(path);
    pages++;

    let html: string;
    try {
      const res = await fetch(ORIGIN + path, { headers: { "User-Agent": UA, Accept: "text/html" }, signal: AbortSignal.timeout(25000) });
      if (!res.ok) continue;
      html = await res.text();
    } catch {
      continue;
    }

    for (const product of productsFrom(html)) {
      if (!product.available || seenSlugs.has(product.slug)) continue;
      const name = product.name.replace(/^\[[^\]]+\]\s*/, "").replace(/\s+/g, " ").trim();
      if (name.length < 4) continue;
      const size = sizeOf(name);
      const match = matchWords(name, size);
      if (match.length === 0) continue;
      const mapping = mapCategory(path);
      seenSlugs.add(product.slug);
      lines.push(JSON.stringify({
        item: { name, category: mapping.category, unit: size ?? "each", group: mapping.group },
        retailer: "FairPrice",
        url: `${ORIGIN}/product/${product.slug}`,
        match,
        note: `FairPrice category walk ${path}, 2026-12-14`,
      }));
    }

    for (const [href] of html.matchAll(/href="(\/category\/[a-z0-9-]+)"/g)) {
      if (!/supplier/.test(href) && !seenPaths.has(href) && queue.length + pages < maxPages * 3) queue.push(href);
    }

    if (pages % 20 === 0) console.error(`${pages} pages, ${lines.length} products, queue ${queue.length}`);
    await new Promise((r) => setTimeout(r, 1100));
  }

  writeFileSync(out, lines.join("\n") + (lines.length ? "\n" : ""));
  console.log(`wrote ${lines.length} candidates from ${pages} category pages to ${out}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
