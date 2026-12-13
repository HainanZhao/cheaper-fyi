import { describe, expect, it } from "vitest";
import { extractWithRecipe, fetchRecipeBody, readJsonPath, runRecipeRequest, validateRecipe, type Recipe } from "../lib/pricing/recipe";

const base = { key: "test-shop", hosts: ["example.com"], format: "html" as const };

describe("readJsonPath", () => {
  it("walks objects, indexes and type filters", () => {
    const page = {
      "@graph": [
        { "@type": "BreadcrumbList", name: "crumbs" },
        { "@type": "Product", name: "Chicken", offers: [{ price: "6.95", priceCurrency: "SGD" }] },
      ],
    };
    expect(readJsonPath(page, "@graph[#Product].offers.price")).toEqual(["6.95"]);
    expect(readJsonPath(page, "@graph[#Product].name")).toBe("Chicken");
    expect(readJsonPath(page, "@graph[0].name")).toBe("crumbs");
    expect(readJsonPath(page, "missing.path")).toBeUndefined();
  });
});

describe("validateRecipe", () => {
  it("accepts a minimal recipe", () => {
    const result = validateRecipe({
      ...base,
      fields: { name: { css: "h1" }, price: { css: ".price" } },
    });
    expect(result.ok).toBe(true);
  });
  it("rejects a recipe without a price selector", () => {
    const result = validateRecipe({ ...base, fields: { name: { css: "h1" } } });
    expect(result).toEqual({ ok: false, error: "fields.price must be exactly one of json/css/text" });
  });
  it("rejects unknown formats and bad keys", () => {
    expect(validateRecipe({ ...base, format: "yaml", fields: { name: { css: "h1" }, price: { css: ".p" } } }).ok).toBe(false);
    expect(validateRecipe({ ...base, key: "Not Valid!", fields: { name: { css: "h1" }, price: { css: ".p" } } }).ok).toBe(false);
  });
});

describe("extractWithRecipe", () => {
  it("reads a JSON-LD product, its offer price and schema.org availability", () => {
    const recipe: Recipe = {
      key: "jsonld-shop",
      hosts: ["example.com"],
      format: "json-ld",
      root: "@graph",
      fields: {
        name: { json: "[#Product].name" },
        price: { json: "[#Product].offers.price" },
        currency: { json: "[#Product].offers.priceCurrency" },
        available: { json: "[#Product].offers.availability" },
        imageUrl: { json: "[#Product].image" },
      },
    };
    const html = `<html><head><script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "WebSite", name: "Shop" },
        { "@type": "Product", name: "Seara Chicken Breast 1kg", image: "/img/chicken.jpg", offers: { price: "6.95", priceCurrency: "SGD", availability: "https://schema.org/InStock" } },
      ],
    })}</script></head><body></body></html>`;
    const x = extractWithRecipe(recipe, html, "https://example.com/p/chicken");
    expect(x).toMatchObject({ name: "Seara Chicken Breast 1kg", price: 6.95, currency: "SGD", available: true, method: "recipe" });
    expect(x.imageUrl).toBe("https://example.com/img/chicken.jpg");
  });

  it("unwraps a JSON-LD ImageObject", () => {
    const recipe: Recipe = {
      key: "jsonld-shop",
      hosts: ["example.com"],
      format: "json-ld",
      fields: {
        name: { json: "[#Product].name" },
        price: { json: "[#Product].offers.price" },
        imageUrl: { json: "[#Product].image" },
      },
    };
    const html = `<script type="application/ld+json">${JSON.stringify({
      "@type": "Product", name: "Cream", offers: { price: 112 }, image: { "@type": "ImageObject", url: "https://cdn.example.com/c.jpg" },
    })}</script>`;
    expect(extractWithRecipe(recipe, html, "https://example.com/p/cream").imageUrl).toBe("https://cdn.example.com/c.jpg");
  });

  it("marks an OutOfStock offer as unavailable", () => {
    const recipe: Recipe = {
      key: "jsonld-shop",
      hosts: ["example.com"],
      format: "json-ld",
      fields: {
        name: { json: "[#Product].name" },
        price: { json: "[#Product].offers.price" },
        available: { json: "[#Product].offers.availability" },
      },
    };
    const html = `<script type="application/ld+json">${JSON.stringify({
      "@type": "Product", name: "Thing", offers: { price: 3, availability: "https://schema.org/OutOfStock" },
    })}</script>`;
    expect(extractWithRecipe(recipe, html, "https://example.com/p/thing").available).toBe(false);
  });

  it("reads an embedded JSON payload through a root path", () => {
    const recipe: Recipe = {
      key: "next-shop",
      hosts: ["example.com"],
      format: "embedded-json",
      scriptId: "__NEXT_DATA__",
      root: "props.pageProps.product",
      fields: {
        name: { json: "title" },
        price: { json: "pricing.now", regex: "([0-9.]+)" },
        regularPrice: { json: "pricing.was" },
        available: { json: "inStock" },
        imageUrl: { json: "media[0].src" },
      },
    };
    const payload = { props: { pageProps: { product: { title: "Rice 5kg", pricing: { now: "S$12.90", was: 15.5 }, inStock: true, media: [{ src: "https://cdn.example.com/rice.jpg" }] } } } };
    const html = `<html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(payload)}</script></body></html>`;
    const x = extractWithRecipe(recipe, html, "https://example.com/p/rice");
    expect(x).toMatchObject({ name: "Rice 5kg", price: 12.9, regularPrice: 15.5, available: true });
    expect(x.imageUrl).toBe("https://cdn.example.com/rice.jpg");
  });

  it("reads HTML selectors, applies a price regex and an in-stock phrase", () => {
    const recipe: Recipe = {
      key: "html-shop",
      hosts: ["example.com"],
      format: "html",
      availableText: "add to cart",
      fields: {
        name: { css: "h1.product-title" },
        price: { css: ".price-now", regex: "S\\$\\s*([0-9.,]+)" },
        available: { css: "button.buy" },
        promo: { css: ".promo" },
      },
    };
    const html = `<html><body><h1 class="product-title"> Milo 1kg </h1>
      <div class="price-now">S$ 13.45</div><button class="buy">Add to cart</button><div class="promo">2 for $25</div></body></html>`;
    const x = extractWithRecipe(recipe, html, "https://example.com/p/milo");
    expect(x).toMatchObject({ name: "Milo 1kg", price: 13.45, available: true, promo: "2 for $25" });
  });

  it("treats a missing stock element as out of stock and a missing name as a layout change", () => {
    const recipe: Recipe = {
      key: "html-shop",
      hosts: ["example.com"],
      format: "html",
      fields: { name: { css: "h1" }, price: { css: ".p" }, available: { css: "button.buy" } },
    };
    expect(extractWithRecipe(recipe, `<h1>Thing</h1><div class="p">S$3.00</div>`, "https://example.com/x").available).toBe(false);
    expect(() => extractWithRecipe(recipe, `<div class="p">S$3.00</div>`, "https://example.com/x")).toThrow(/layout changed/);
  });
});

describe("recipe requests", () => {
  it("accepts request config and rejects a bad method or URL", () => {
    const base = { key: "api-shop", hosts: ["api.example.com"], format: "json" as const, fields: { name: { json: "name" }, price: { json: "price" } } };
    expect(validateRecipe({ ...base, request: { method: "POST", url: "https://api.example.com/menu", headers: { "X-Site": "sg" }, body: { store: 1 } } }).ok).toBe(true);
    expect(validateRecipe({ ...base, request: { method: "PUT" } }).ok).toBe(false);
    expect(validateRecipe({ ...base, request: { url: "ftp://example.com" } }).ok).toBe(false);
    expect(validateRecipe({ ...base, request: { headers: { A: 1 } } }).ok).toBe(false);
  });

  it("sends a JSON POST body and merges headers", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify({ name: "Pepperoni Pizza", price: 15.9 }), { status: 200 });
    }) as typeof fetch;
    try {
      const recipe: Recipe = {
        key: "api-shop", hosts: ["api.example.com"], format: "json",
        request: { method: "POST", headers: { "X-Site": "sg" }, body: { store: 1 } },
        fields: { name: { json: "name" }, price: { json: "price" } },
      };
      const page = await fetchRecipeBody(recipe, "https://api.example.com/menu", "test-agent");
      const init = calls[0].init;
      expect(init.method).toBe("POST");
      expect(init.body).toBe(JSON.stringify({ store: 1 }));
      expect((init.headers as Record<string, string>)["X-Site"]).toBe("sg");
      expect((init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
      expect(extractWithRecipe(recipe, page.text, page.url)).toMatchObject({ name: "Pepperoni Pizza", price: 15.9 });
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe("recipe chains", () => {
  it("saves a token from the first step and uses it in the next", async () => {
    const calls: { url: string; init: { method: string; headers: Record<string, string>; body?: string } }[] = [];
    const recipe: Recipe = {
      key: "chain-shop", hosts: ["api.example.com"], format: "json",
      request: {
        chain: [
          { url: "https://api.example.com/auth/token?store=${store}", method: "POST", save: { token: "result.token" } },
          { url: "https://api.example.com/menu?token=${token}&store=${store}", headers: { "X-Site": "sg" } },
        ],
        vars: { store: "12" },
      },
      fields: { name: { json: "items[0].name" }, price: { json: "items[0].price" } },
    };
    const page = await runRecipeRequest(recipe, "https://api.example.com/ignored", "ua", async (url, init) => {
      calls.push({ url, init });
      if (url.includes("/auth/token")) return { text: JSON.stringify({ result: { token: "abc123" } }), url };
      return { text: JSON.stringify({ items: [{ name: "Pepperoni Pizza", price: 15.9 }] }), url };
    });
    expect(calls[0].url).toBe("https://api.example.com/auth/token?store=12");
    expect(calls[0].init.method).toBe("POST");
    expect(calls[1].url).toBe("https://api.example.com/menu?token=abc123&store=12");
    expect(calls[1].init.headers["X-Site"]).toBe("sg");
    expect(extractWithRecipe(recipe, page.text, page.url)).toMatchObject({ name: "Pepperoni Pizza", price: 15.9 });
  });

  it("rejects an invalid chain", () => {
    const base = { key: "chain-shop", hosts: ["api.example.com"], format: "json" as const, fields: { name: { json: "n" }, price: { json: "p" } } };
    expect(validateRecipe({ ...base, request: { chain: [{ url: "http://api.example.com/x" }] } }).ok).toBe(false);
    expect(validateRecipe({ ...base, request: { chain: [] } }).ok).toBe(false);
    expect(validateRecipe({ ...base, request: { chain: [{ url: "https://api.example.com/x", save: { t: 1 } }] } }).ok).toBe(false);
    expect(validateRecipe({ ...base, request: { chain: [{ url: "https://api.example.com/x" }], vars: { a: 1 } } }).ok).toBe(false);
  });
});

describe("chain with a source-specific final step", () => {
  it("uses the source URL for the last step and negates an out-of-stock flag", async () => {
    const seen: string[] = [];
    const recipe: Recipe = {
      key: "ph", hosts: ["api.example.com"], format: "json",
      request: { chain: [{ url: "https://api.example.com/token", method: "POST", save: { token: "result.token" } }, { headers: { Authorization: "Bearer ${token}" } }] },
      fields: { name: { json: "result.title.lang1" }, price: { json: "result.price" }, available: { json: "result.isProductOutOfStock", negate: true } },
    };
    const page = await runRecipeRequest(recipe, "https://api.example.com/product?ean=1", "ua", async (url, init) => {
      seen.push(url);
      if (url.endsWith("/token")) return { text: JSON.stringify({ result: { token: "t0" } }), url };
      expect(init.headers.Authorization).toBe("Bearer t0");
      return { text: JSON.stringify({ result: { title: { lang1: "Hawaiian Pizza" }, price: 29.95, isProductOutOfStock: true } }), url };
    });
    expect(seen[1]).toBe("https://api.example.com/product?ean=1");
    expect(extractWithRecipe(recipe, page.text, page.url)).toMatchObject({ name: "Hawaiian Pizza", price: 29.95, available: false });
  });

  it("requires a URL on every step except the last", () => {
    const base = { key: "ph", hosts: ["api.example.com"], format: "json" as const, fields: { name: { json: "n" }, price: { json: "p" } } };
    expect(validateRecipe({ ...base, request: { chain: [{ method: "POST" }, { url: "https://api.example.com/x" }] } }).ok).toBe(false);
    expect(validateRecipe({ ...base, request: { chain: [{ url: "https://api.example.com/t", method: "POST" }, {}] } }).ok).toBe(true);
  });
});
