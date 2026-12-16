import Link from "next/link";
import ItemFacts from "./ItemFacts";
import ItemPrice, { type ItemPriceData } from "./ItemPrice";

export type ItemPreview = ItemPriceData & {
  high?: number; variant?: string; fixed?: boolean; tone?: string;
};

export default function ItemSkeleton({ name, image, preview = {} }: {
  name?: string; image?: string; preview?: ItemPreview;
}) {
  const { retailer, observedAt, age, high, variant, fixed, tone } = preview;
  return (
    <div className="item-page item-loading">
      <Link href="/" className="back" prefetch={false}>← Back to all prices</Link>
      <div className="hero-item hero-item-photo">
        <div className={`product-photo-frame skeleton${tone ? ` tone-${tone}` : ""}`}>
          {image && <img className="product-photo" src={image} alt="" width={360} height={330} />}
        </div>
        <div>
          <div className="hero-head">
            <p className="product-category section-label" role="status">Loading price history…</p>
            {name ? <h1>{name}</h1> : <div className="skeleton skeleton-title" />}
            {variant && <p className="product-variant">{variant}</p>}
            {fixed && <span className="badge">Fixed — can’t shop around</span>}
          </div>
          <ItemPrice {...preview} />
          <div aria-hidden="true">
            <div><span className="button cta skeleton">Check current price at {retailer ?? "the shop"} ↗</span></div>
            <span className="item-alert-link skeleton">Get price-drop alerts ↓</span>
          </div>
        </div>
      </div>
      <ItemFacts values={{ high }} observedAt={observedAt} age={age} />
      <div className="history" aria-hidden="true">
        <h2>Price history</h2>
        <div className="skeleton skeleton-chart" />
      </div>
    </div>
  );
}
