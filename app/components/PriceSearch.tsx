"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Hit = { id: number; name: string; price: string };

export default function PriceSearch() {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ hits: Hit[]; total: number } | null>(null);
  const trimmed = query.trim();
  const terms = trimmed.length > 0;

  // Suggestions come from the catalogue search API on demand, so the homepage
  // HTML does not carry every product just for the dropdown.
  useEffect(() => {
    if (!trimmed) {
      setResult(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/suggest?q=${encodeURIComponent(trimmed)}`, { signal: controller.signal });
        if (res.ok) setResult(await res.json());
      } catch {
        /* aborted or offline: keep the previous list */
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed]);

  const hits = result?.hits ?? [];
  const total = result?.total ?? 0;
  const status = !result
    ? "Searching…"
    : total === 0
      ? "No matching items"
      : total === 1
        ? "1 matching item"
        : `Showing ${hits.length} of ${total} matching items`;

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
      <div className={terms ? "search-results" : undefined}>
        <p className="search-count" role="status">{terms ? status : ""}</p>
        {hits.length > 0 && (
          <ul>
            {hits.map(({ id, name, price }) => (
              <li key={id}>
                <Link href={`/item/${id}`} prefetch={false}>
                  <span>{name}</span>
                  <span className="price">{price}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {total > 0 && (
          <p className="search-all">
            <Link href={`/search?q=${encodeURIComponent(trimmed)}`}>See all {total} {total === 1 ? "result" : "results"} →</Link>
          </p>
        )}
      </div>
    </form>
  );
}
