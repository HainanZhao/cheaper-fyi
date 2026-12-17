"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";

type Product = { id: number; name: string; price: number; drop: number; saving: number; popularity: number; card: ReactNode };
type Group = { id: string; label: string; description: string; monthlyTotal: string; products: Product[]; total: number };
type SortOrder = "popular" | "saving" | "drops" | "price-asc" | "price-desc" | "name";

const SHOWN = 8;
const nameOrder = new Intl.Collator("en-SG", { numeric: true, sensitivity: "base" });
const compareName = (a: Product, b: Product) => nameOrder.compare(a.name, b.name) || a.id - b.id;
const compare: Record<SortOrder, (a: Product, b: Product) => number> = {
  popular: (a, b) => b.popularity - a.popularity || compareName(a, b),
  saving: (a, b) => b.saving - a.saving || b.drop - a.drop || compareName(a, b),
  drops: (a, b) => b.drop - a.drop || compareName(a, b),
  "price-asc": (a, b) => a.price - b.price || compareName(a, b),
  "price-desc": (a, b) => b.price - a.price || compareName(a, b),
  name: compareName,
};

export default function CatalogGroups({ groups }: { groups: Group[] }) {
  const [sort, setSort] = useState<SortOrder>("popular");
  return (
    <>
      <label className="catalog-sort">
        <span>Sort popular items by</span>
        <select value={sort} onChange={(event) => setSort(event.target.value as SortOrder)}>
          <option value="popular">Most popular</option>
          <option value="saving">Biggest saving per month</option>
          <option value="drops">Biggest % drop</option>
          <option value="price-asc">Price, low to high</option>
          <option value="price-desc">Price, high to low</option>
          <option value="name">Name, A to Z</option>
        </select>
      </label>
      {groups.map(({ id, label, description, monthlyTotal, products, total }) => (
        <section key={id} id={id}>
          <div className="group-head">
            <h2>{label}</h2>
            <span className="price">{monthlyTotal}<small> /month</small></span>
          </div>
          <p className="group-desc">{description}</p>
          {products.length ? (
            <>
              <ul className="product-grid">{products.toSorted(compare[sort]).slice(0, SHOWN).map(({ card }) => card)}</ul>
              {total > SHOWN && (
                <p className="group-more">
                  <Link href={`/search?group=${encodeURIComponent(id)}`}>
                    See all {total.toLocaleString("en-SG")} items
                  </Link>
                </p>
              )}
            </>
          ) : <p className="empty">No items available in this basket.</p>}
        </section>
      ))}
    </>
  );
}
