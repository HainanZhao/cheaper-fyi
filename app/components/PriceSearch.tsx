"use client";

import Link from "next/link";
import type { ItemPreview } from "./ItemSkeleton";
import ItemLink from "./ItemLink";
import { useEffect, useState } from "react";

type Hit = ItemPreview & { id: number; name: string; price: string };
type Result = { hits: Hit[]; total: number };
type SearchState = "idle" | "loading" | "ready" | "error";

export default function PriceSearch() {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [searchState, setSearchState] = useState<SearchState>("idle");
  const [activeIndex, setActiveIndex] = useState(-1);
  const trimmed = query.trim();
  const [dismissed, setDismissed] = useState(false);
  const terms = !dismissed && trimmed.length > 0;

  // Suggestions come from the catalogue search API on demand, so the homepage
  // HTML does not carry every product just for the dropdown.
  useEffect(() => {
    setActiveIndex(-1);
    if (!trimmed) {
      setResult(null);
      setSearchState("idle");
      return;
    }
    // Never associate the previous query's products with the new input value.
    setResult(null);
    setSearchState("loading");
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/suggest?q=${encodeURIComponent(trimmed)}`, { signal: controller.signal });
        if (!res.ok) throw new Error("Suggestions unavailable");
        const next = await res.json() as Result;
        if (!controller.signal.aborted) {
          setResult(next);
          setSearchState("ready");
        }
      } catch (error) {
        if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
        setResult(null);
        setSearchState("error");
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed]);

  useEffect(() => {
    if (activeIndex < 0 || !result) return;
    const option = document.getElementById(`price-search-option-${result.hits[activeIndex]?.id}`);
    const panel = option?.closest(".search-results");
    if (!option || !panel) return;
    const optionRect = option.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    if (optionRect.top < panelRect.top) panel.scrollTop -= panelRect.top - optionRect.top;
    if (optionRect.bottom > panelRect.bottom) panel.scrollTop += optionRect.bottom - panelRect.bottom;
  }, [activeIndex, result]);

  const hits = result?.hits ?? [];
  const total = result?.total ?? 0;
  const status = searchState === "loading"
    ? "Searching…"
    : searchState === "error"
      ? "Couldn’t load suggestions. Press Enter to search all tracked prices."
      : !result
        ? ""
        : total === 0
          ? "No matching items"
          : total === 1
            ? "1 matching item"
            : `Showing ${hits.length} of ${total} matching items`;

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape" && terms) {
      event.preventDefault();
      setActiveIndex(-1);
      setDismissed(true);
      return;
    }
    if (event.key.startsWith("Arrow")) setDismissed(false);
    if (!hits.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) => {
        if (event.key === "ArrowDown") return (current + 1) % hits.length;
        return current <= 0 ? hits.length - 1 : current - 1;
      });
    } else if (event.key === "Enter" && activeIndex >= 0) {
      event.preventDefault();
      document.getElementById(`price-search-option-${hits[activeIndex].id}`)?.click();
    }
  }

  return (
    <form onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) { setDismissed(true); setActiveIndex(-1); } }} action="/search" method="get" className="price-search" role="search" aria-label="Find a tracked item">
      <label className="sr-only" htmlFor="price-search">Find a product</label>
      <div className="search-controls">
        <div className="search-field">
          <span className="search-icon" aria-hidden />
          <input
            id="price-search"
            name="q"
            type="search"
            role="combobox"
            autoComplete="off"
            placeholder="Find a product"
            value={query}
            onChange={(event) => { setDismissed(false); setQuery(event.target.value); }}
            onFocus={() => setDismissed(false)}
            onKeyDown={onKeyDown}
            aria-autocomplete="list"
            aria-controls={terms ? "price-search-options" : undefined}
            aria-expanded={terms}
            aria-activedescendant={activeIndex >= 0 ? `price-search-option-${hits[activeIndex]?.id}` : undefined}
            aria-busy={searchState === "loading"}
          />
        </div>
        <button type="submit" className="search-submit">Search</button>
      </div>
      <div className={terms ? "search-results" : undefined} aria-busy={searchState === "loading"}>
        <p className="search-count" role="status">{terms ? status : ""}</p>
        {terms && (
          <ul id="price-search-options" role="listbox" aria-label="Matching products">
            {hits.map(({ id, name, price, ...preview }, index) => (
              <li key={id} role="presentation">
                <ItemLink itemName={name} preview={{ ...preview, price }}
                  id={`price-search-option-${id}`}
                  role="option"
                  aria-selected={activeIndex === index}
                  tabIndex={-1}
                  className={activeIndex === index ? "active" : undefined}
                  href={`/item/${id}`}
                  prefetch={false}
                  onMouseEnter={() => setActiveIndex(index)}
                >
                  <span>{name}</span>
                  <span className="price">{price}</span>
                </ItemLink>
              </li>
            ))}
          </ul>
        )}
        {terms && total > 0 && (
          <p className="search-all">
            <Link href={`/search?q=${encodeURIComponent(trimmed)}`}>See all {total} {total === 1 ? "result" : "results"} →</Link>
          </p>
        )}
      </div>
    </form>
  );
}
