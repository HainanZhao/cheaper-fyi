"use client";

import { useState } from "react";
import { ProductTile, ReversalTile, type ProductTileData, type ReversalTileData } from "./PriceCards";

type Props =
  | { kind: "products"; cards: ProductTileData[] }
  | { kind: "reversals"; cards: ReversalTileData[] };

export default function ExpandCards(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <details className="pending" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>{open ? "Show fewer" : `See ${props.cards.length} more${props.kind === "reversals" ? " products" : ""}`}</summary>
      {open && (props.kind === "products" ? (
        <ul className="product-grid">
          {props.cards.map(card => <ProductTile key={card.id} card={card} />)}
        </ul>
      ) : (
        <div className="reversal-grid">
          {props.cards.map(card => <ReversalTile key={card.id} card={card} />)}
        </div>
      ))}
    </details>
  );
}
