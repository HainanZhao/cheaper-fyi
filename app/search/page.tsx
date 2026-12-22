import { searchPreview } from "../../lib/item-preview";
import ItemLink from "../components/ItemLink";
import type { Metadata } from "next";
import Link from "next/link";
import { fmt, fmtDate } from "../../lib/data";
import { searchByGroup, searchCatalogue } from "../../lib/search";
import { ProgressivePhoto } from "../components/ProgressivePhoto";

export const metadata: Metadata = { robots: { index: false, follow: true }, title: "Search tracked prices — cheaper.fyi" };

const STALE_DAYS = 3;

function pageHref(q: string, page: number, group?: string) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (group) params.set("group", group);
  if (page > 1) params.set("page", String(page));
  const s = params.toString();
  return s ? `/search?${s}` : "/search";
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string; group?: string }> }) {
  const { q: raw, page, group } = await searchParams;
  const q = typeof raw === "string" ? raw : "";
  const byGroup = group === "core" || group === "durables" || group === "optional" ? group : undefined;
  const result = byGroup ? await searchByGroup(byGroup, Number(page ?? 1)) : await searchCatalogue(q, Number(page ?? 1));
  const searched = result.terms.length > 0 || Boolean(byGroup);

  const status = byGroup
    ? `${result.total.toLocaleString("en-SG")} items in this basket`
    : !searched
    ? "Search the prices we track — type a product, brand or category."
    : result.total === 0
      ? `No tracked items match “${result.query}”.`
      : result.total === 1
        ? "1 matching item"
        : `${result.total} matching items`;

  return (
    <section className="search-page">
      <h1>Search prices</h1>
      <form action="/search" method="get" className="search-page-form" role="search">
        <label htmlFor="q">Find a tracked product or service</label>
        <div className="search-page-field">
          <span className="search-icon" aria-hidden />
          <input id="q" name="q" type="search" defaultValue={q} placeholder="Try rice, milk, pizza, shampoo or a brand" autoComplete="off" />
          <button type="submit">Search</button>
        </div>
      </form>

      <p className="search-count" role="status">{status}</p>

      {result.hits.length > 0 && (
        <ul className="search-grid">
          {result.hits.map((hit) => {
            const preview = searchPreview(hit);
            return (
              <li key={hit.id}>
                <ItemLink itemName={hit.name} preview={preview} href={`/item/${hit.id}`} className="search-hit" prefetch={false}>
                  <span className="search-hit-photo">
                    {hit.image
                      ? <ProgressivePhoto src={hit.image} width={168} height={120} sizes="84px" alt={hit.name} />
                      : <span className="search-hit-placeholder" aria-hidden />}
                  </span>
                  <span className="search-hit-body">
                    <span className="item-name">{hit.name}</span>
                    <span className="item-meta">{hit.category}{hit.unit && hit.unit !== "each" ? ` · ${hit.unit}` : ""}</span>
                    <span className="search-hit-price">
                      {hit.price !== null ? <span className="price">{fmt(hit.price)}</span> : <span className="item-meta">No price yet</span>}
                      {hit.retailer && <span className="item-meta">{hit.retailer}</span>}
                    </span>
                    {hit.observedAt && <span className="item-meta">Checked {fmtDate(hit.observedAt)}{preview.age >= STALE_DAYS ? ` · ${preview.age} days old` : ""}</span>}
                  </span>
                </ItemLink>
              </li>
            );
          })}
        </ul>
      )}

      {result.pages > 1 && (
        <nav className="search-pager" aria-label="Search result pages">
          {result.page > 1 && <Link href={pageHref(result.query, result.page - 1, byGroup)} rel="prev">← Previous</Link>}
          <span>Page {result.page} of {result.pages}</span>
          {result.page < result.pages && <Link href={pageHref(result.query, result.page + 1, byGroup)} rel="next">Next →</Link>}
        </nav>
      )}

      {searched && result.total === 0 && (
        <p className="muted">
          Try a shorter phrase, a brand (Seara, Milo, Panadol) or a category (dairy, household, pizza).
        </p>
      )}
    </section>
  );
}
