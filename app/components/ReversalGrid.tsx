"use client";

import { useRef, useState } from "react";
import { ReversalTile, type ReversalTileData } from "./PriceCards";

const PREVIEW = 3;
const PAGE_SIZE = 6;

export default function ReversalGrid({ cards }: { cards: ReversalTileData[] }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [page, setPage] = useState<number | null>(null);
  const pages = Math.ceil(cards.length / PAGE_SIZE);
  const start = (page ?? 0) * PAGE_SIZE;
  const end = Math.min(cards.length, start + (page === null ? PREVIEW : PAGE_SIZE));

  function moveTo(next: number | null) {
    setPage(next);
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView?.({ block: "start" });
  }

  return (
    <section className="more-reversals" aria-labelledby="more-reversals-title">
      <div className="reversal-heading">
        <h2 id="more-reversals-title" ref={heading} tabIndex={-1}>More price reversals</h2>
        <span role="status">{start + 1}–{end} of {cards.length} {cards.length === 1 ? "product" : "products"}</span>
      </div>
      <div className="reversal-grid" id="reversal-results">
        {cards.slice(start, end).map(card => <ReversalTile key={card.id} card={card} />)}
      </div>
      {cards.length > PREVIEW && (
        <div className="reversal-controls">
          {page === null ? (
            <button type="button" aria-controls="reversal-results" onClick={() => moveTo(0)}>
              {pages > 1 ? `Browse all ${cards.length} products` : `See ${cards.length - PREVIEW} more`}
            </button>
          ) : (
            <>
              {pages > 1 && (
                <>
                  <button type="button" disabled={page === 0} onClick={() => moveTo(page - 1)}>Previous</button>
                  <select aria-label="Reversal page" value={page} onChange={e => moveTo(Number(e.target.value))}>
                    {Array.from({ length: pages }, (_, i) => <option key={i} value={i}>{i + 1} of {pages}</option>)}
                  </select>
                  <button type="button" disabled={page === pages - 1} onClick={() => moveTo(page + 1)}>Next</button>
                </>
              )}
              <button type="button" className="collapse-grid" onClick={() => moveTo(null)}>Show fewer</button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
