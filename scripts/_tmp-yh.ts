import { productImageUrl } from "../lib/pricing/images";

type Variant = { price?: string; compare_at_price?: string | null; available?: boolean; title?: string };
type Product = { title: string; handle: string; product_type?: string; tags?: string[]; variants?: Variant[]; images?: { src: string }[] };

async function main() {
  const token = process.env.SCAN_REVIEW_TOKEN!;
  const deals: { kind: "yuehwa"; url: string; name: string; price: number; regularPrice: number; imageUrl: string; category: string; unit: string; group: "core" | "durables" | "optional"; note: string }[] = [];
  for (let page = 1; page <= 20; page++) {
    const res = await fetch(`https://yuehwa.com.sg/products.json?limit=250&page=${page}`, { headers: { "User-Agent": "Mozilla/5.0" } });
    if (!res.ok) break;
    const data = await res.json() as { products?: Product[] };
    const products = data.products ?? [];
    if (!products.length) break;
    for (const p of products) {
      const url = `https://yuehwa.com.sg/products/${p.handle}`;
      const image = p.images?.[0]?.src ? productImageUrl(url, p.images[0].src) : null;
      if (!image) continue;
      let best: { price: number; regular: number; title?: string } | null = null;
      for (const v of p.variants ?? []) {
        const price = Number(v.price), regular = Number(v.compare_at_price);
        if (!v.available || !(price > 0) || !(regular > price)) continue;
        if (!best || regular - price > best.regular - best.price) best = { price, regular, title: v.title };
      }
      if (!best) continue;
      const text = `${p.title} ${p.product_type ?? ""} ${(p.tags ?? []).join(" ")}`.toLowerCase();
      const group = /health|medicine|supplement|tea|herb/.test(text) ? "core" : "core";
      deals.push({
        kind: "yuehwa", url, name: p.title, price: best.price, regularPrice: best.regular, imageUrl: image,
        category: /medicine|herb|supplement|health/.test(text) ? "Health" : "Food",
        unit: best.title && best.title !== "Default Title" ? best.title : "each",
        group: group as "core", note: p.product_type ?? "",
      });
    }
  }
  deals.sort((a, b) => (b.regularPrice - b.price) / b.regularPrice - (a.regularPrice - a.price) / a.regularPrice);
  const picked = deals.slice(0, 120);
  console.log("sale items", deals.length, "picked", picked.length);
  let added = 0, updated = 0;
  for (let k = 0; k < picked.length; k += 50) {
    const res = await fetch("https://www.cheaper.fyi/api/harvest/ingest", {
      method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ entries: picked.slice(k, k + 50), finish: false }),
    });
    if (!res.ok) throw new Error(`ingest ${res.status} ${await res.text()}`);
    const r = await res.json() as { added: number; updated: number };
    added += r.added; updated += r.updated;
  }
  const res = await fetch("https://www.cheaper.fyi/api/harvest/ingest", {
    method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ entries: [], finish: true }),
  });
  console.log("ingest", added, updated, res.status);
}
main().catch((e) => { console.error(e); process.exit(1); });
