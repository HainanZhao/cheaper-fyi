"use client";

import Link from "next/link";
import { useState } from "react";

type Product = { id: number; name: string; category: string; price: string };

export default function PriceSearch({ products }: { products: Product[] }) {
  const [query, setQuery] = useState("");
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = terms.length
    ? products.filter(({ name, category }) => {
        const searchable = `${name} ${category}`.toLowerCase();
        return terms.every((term) => searchable.includes(term));
      })
    : [];
  const visible = matches.slice(0, 8);
  const count = matches.length === 1 ? "1 matching item" : `${matches.length} matching items`;
  const status = matches.length === 0 ? "No matching items" : matches.length > visible.length ? `Showing ${visible.length} of ${count}` : count;

  return (
    <form action="/search" method="get" className="price-search" role="search" aria-label="Find a tracked item">
      <label htmlFor="price-search">Find a product</label>
      <div className="search-field">
        <span className="search-icon" aria-hidden />
        <input
          id="price-search"
          name="q"
          type="search"
          autoComplete="off"
          placeholder="Try rice, cat food or a brand"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <div className={terms.length ? "search-results" : undefined}>
        <p className="search-count" role="status">{terms.length > 0 ? status : ""}</p>
        {visible.length > 0 && (
          <ul>
            {visible.map(({ id, name, price }) => (
              <li key={id}>
                <Link href={`/item/${id}`} prefetch={false}>
                  <span>{name}</span>
                  <span className="price">{price}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {matches.length > 0 && (
          <p className="search-all">
            <Link href={`/search?q=${encodeURIComponent(query.trim())}`}>See all {matches.length} {matches.length === 1 ? "result" : "results"} →</Link>
          </p>
        )}
      </div>
    </form>
  );
}
