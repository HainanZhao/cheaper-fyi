"use client";

import { useState } from "react";
import { ProductTile, type ProductTileData } from "./PriceCards";

export default function ExpandCards({ cards }: { cards: ProductTileData[] }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="pending" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>{open ? "Show fewer" : `See ${cards.length} more`}</summary>
      {open && (
        <ul className="product-grid">
          {cards.map(card => <ProductTile key={card.id} card={card} />)}
        </ul>
      )}
    </details>
  );
}
