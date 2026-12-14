/**
 * Harvest Decathlon Singapore products from its public sitemap.
 *
 * `npm run harvest:decathlon -- --out=/tmp/decathlon.jsonl --limit=400`
 *
 * Product pages embed a Next payload with the model, one variant per size and the
 * SGD price. The scan checks the chosen variant through Decathlon's stock API,
 * so each candidate carries the decathlonOffer ids it needs.
 */
import { writeFileSync } from "node:fs";
import { load } from "cheerio";

const UA = "Mozilla/5.0 (compatible; cheaper.fyi price checker; +https://cheaper.fyi)";
const SITEMAPS = ["https://www.decathlon.sg/p/sitemap_1.xml", "https://www.decathlon.sg/p/sitemap_2.xml"];
const STOP = new Set(["unisex", "mens", "womens", "kids", "adult", "black", "white", "blue", "red", "green", "grey", "new"]);

const SIZE = /(\d+(?:\.\d+)?)\s*(kg|g|ml|l|cm|mm)\b/i;

function matchWords(name: string): string[] {
  const tokens = name.toLowerCase().replace(/[^a-z0-9.\s-]/g, " ").split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w) && !SIZE.test(w));
  return [...new Set(tokens.slice(0, 2))];
}

type Item = { skuId: string; optionId: string; modelId: string; name: string; currentPrice: number; desactivated?: boolean; originId?: string };
type Page = {
  modelId?: string;
  partnerName?: string;
  partnerCountry?: string;
  name?: string;
  price?: { value?: number; currency?: string };
  items?: Item[];
};

async function main() {
  const args = process.argv.slice(2);
  const out = args.find((a) => a.startsWith("--out="))?.slice(6) ?? "/tmp/decathlon.jsonl";
  const limit = Number(args.find((a) => a.startsWith("--limit="))?.slice(8) ?? 400);

  const urls: string[] = [];
  for (const sitemap of SITEMAPS) {
    if (urls.length >= limit * 4) break;
    try {
      const res = await fetch(sitemap, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
      const xml = await res.text();
      for (const match of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
        const loc = match[1];
        if (loc.includes("/p/") && loc.endsWith(".html")) urls.push(loc);
      }
    } catch (error) {
      console.error(`skip ${sitemap}: ${(error as Error).message}`);
    }
  }

  const lines: string[] = [];
  const seen = new Set<string>();
  let fetched = 0;

  for (const url of urls) {
    if (lines.length >= limit) break;
    if (seen.has(url)) continue;
    seen.add(url);
    let html: string;
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html" }, signal: AbortSignal.timeout(20000) });
      if (!res.ok) continue;
      html = await res.text();
      fetched++;
    } catch {
      continue;
    }

    const $ = load(html);
    const text = $("script#__NEXT_DATA__").text();
    if (!text) continue;
    let page: Page | undefined;
    try {
      page = JSON.parse(text)?.props?.pageProps?.product as Page | undefined;
    } catch {
      continue;
    }
    // The scan only accepts Decathlon-fulfilled offers sold by DECATHLON SG.
    if (!page?.modelId || !page.items?.length) continue;
    if (page.partnerName !== "DECATHLON" || page.partnerCountry !== "SG") continue;
    const active = page.items.filter((item) => item.desactivated !== true && item.modelId === page!.modelId &&
      item.skuId && item.optionId && item.currentPrice > 0 && item.originId === "dkt-fulfiller-sg");
    const item = active.sort((a, b) => a.currentPrice - b.currentPrice)[0];
    if (!item) continue;
    const name = item.name || page.name || "";
    if (name.length < 4) continue;
    const words = matchWords(name);
    if (!words.length) continue;

    lines.push(JSON.stringify({
      item: { name: name.replace(/\s+/g, " ").trim(), category: "Recreation, Sport & Culture", unit: "each", group: "durables" },
      retailer: "Decathlon",
      url,
      match: words,
      options: { decathlonOffer: { modelId: item.modelId, skuId: item.skuId, optionId: item.optionId } },
      note: "Decathlon SG sitemap, 2026-12-14",
    }));

    if (fetched % 25 === 0) console.error(`${fetched} pages fetched, ${lines.length} products`);
    await new Promise((r) => setTimeout(r, 1100));
  }

  writeFileSync(out, lines.join("\n") + (lines.length ? "\n" : ""));
  console.log(`wrote ${lines.length} Decathlon candidates from ${fetched} pages to ${out}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
