import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkSource, findReplacement, packWeightKg } from "../lib/pricing/check";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const SEARA = "https://www.fairprice.com.sg/product/seara-frozen-chicken-breast-1kg-13178140";
const src = { itemId: 34, retailer: "FairPrice", url: SEARA, match: ["chicken", "breast", "1kg"] };

/** Serves fixture HTML by URL; anything else 404s. */
function stubFetch(pages: Record<string, string>, finalUrl?: string) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const body = pages[url];
    return { ok: !!body, status: body ? 200 : 404, url: finalUrl ?? url, text: async () => body ?? "" } as unknown as Response;
  }));
}

afterEach(() => vi.unstubAllGlobals());

describe("checkSource", () => {
  it("records a matching official price", async () => {
    stubFetch({ [SEARA]: fixture("fairprice-single-promo.html") });
    const r = await checkSource(src, null);
    expect(r).toMatchObject({ ok: true, price: 6.95, excludeFromDrops: false });
  });

  it("rejects a page that now shows another product", async () => {
    stubFetch({ [SEARA]: fixture("fairprice-single-promo.html") });
    const r = await checkSource({ ...src, match: ["chicken", "thigh"] }, null);
    expect(r).toMatchObject({ ok: false, kind: "name_mismatch" });
  });

  it("rejects a non-official URL before fetching", async () => {
    stubFetch({});
    const r = await checkSource({ ...src, url: "https://groci.sg/plan" }, null);
    expect(r).toMatchObject({ ok: false, kind: "not_official" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rejects redirects off the shop's site", async () => {
    stubFetch({ [SEARA]: fixture("fairprice-single-promo.html") }, "https://example.com/landing");
    expect(await checkSource(src, null)).toMatchObject({ ok: false, kind: "redirected" });
  });

  it("reports a gone page as not_found", async () => {
    stubFetch({});
    expect(await checkSource(src, null)).toMatchObject({ ok: false, kind: "not_found" });
  });

  it("holds a >40% overnight move, then accepts it once confirmed", async () => {
    stubFetch({ [SEARA]: fixture("fairprice-single-promo.html") });
    const first = await checkSource(src, { price: 14, excludeFromDrops: false });
    expect(first).toMatchObject({ ok: true, excludeFromDrops: true });
    const second = await checkSource(src, { price: 6.95, excludeFromDrops: true });
    expect(second).toMatchObject({ ok: true, excludeFromDrops: false });
  });

  it("prices per kg from the pack weight", async () => {
    stubFetch({ [SEARA]: fixture("fairprice-single-promo.html") });
    const r = await checkSource({ ...src, perWeightKg: 0.5 }, null);
    expect(r).toMatchObject({ ok: true, price: 3.48 });
  });
});

describe("findReplacement", () => {
  it("picks an in-stock search result that matches and isn't excluded", async () => {
    const search = fixture("fairprice-search.html");
    const json = JSON.parse(search.match(/__NEXT_DATA__[^>]*>(.*?)<\/script>/s)![1]);
    const products = json.props.pageProps.data.products as { slug: string; name: string }[];
    const pick = products.find((p) => /whole/i.test(p.name) && !/leg|portion|kampong/i.test(p.name))!;
    // Serve each product page from its own search entry, wrapped like a product page.
    const pages: Record<string, string> = {
      "https://www.fairprice.com.sg/search?query=fresh%20whole%20chicken": search,
    };
    for (const p of products) {
      pages[`https://www.fairprice.com.sg/product/${p.slug}`] =
        `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ product: p })}</script>`;
    }
    stubFetch(pages);
    const r = await findReplacement(
      { itemId: 12, retailer: "FairPrice", search: "fresh whole chicken", match: ["whole chicken"], exclude: ["leg", "portion", "kampong"], perWeightKg: 1 },
      null,
      () => null,
    );
    expect(r?.ok).toBe(true);
    if (r?.ok) {
      expect(r.replacedFrom).toBe("search: fresh whole chicken");
      expect(r.extracted.name).not.toMatch(/leg|portion|kampong/i);
      expect(pick).toBeTruthy();
    }
  });
});

describe("packWeightKg", () => {
  it.each([["Whole Chicken 1.4kg", 1.4], ["Large 1200 G", 1.2], ["Pork 300g", 0.3], ["Shampoo 650ml", null]])("%s → %s", (name, kg) => {
    expect(packWeightKg(name)).toBe(kg);
  });
});
