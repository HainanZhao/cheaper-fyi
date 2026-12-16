import Link from "next/link";
import ItemFacts from "./ItemFacts";
import { fmtDate } from "../../lib/format";

export type ItemPreview = {
  price?: string; retailer?: string | null; observedAt?: string | null; age?: number;
  usage?: string; saving?: boolean; variant?: string; fixed?: boolean; tone?: string;
};

export default function ItemSkeleton({ name, image, preview = {} }: {
  name?: string; image?: string; preview?: ItemPreview;
}) {
  const { price, retailer, observedAt, age = 0, usage, saving, variant, fixed, tone } = preview;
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
          {/* Use the same type and wrapping as the final controls. The preview
              values size the shimmer only, since prices may have changed. */}
          <div aria-hidden="true">
            <div className="hero-price">
              <span className="now price skeleton skeleton-price">{price ?? "S$—.——"}</span>
              {retailer && <span className="per skeleton">at {retailer}</span>}
            </div>
            <p className="price-checked skeleton">
              Price checked {observedAt && fmtDate(observedAt)}{age > 0 ? ` · ${age}d ago` : ""}
            </p>
            {usage && <p className="item-usage detail-usage skeleton">{usage}</p>}
            {saving && <span className="save-chip skeleton">↓ —% · S$—.—— below the adjusted 30-day high</span>}
            <div><span className="button cta skeleton">Check current price at {retailer ?? "the shop"} ↗</span></div>
            <span className="item-alert-link skeleton">Get price-drop alerts ↓</span>
          </div>
        </div>
      </div>
      <ItemFacts observedAt={observedAt} age={age} />
      <div className="history" aria-hidden="true">
        <h2>Price history</h2>
        <div className="skeleton skeleton-chart" />
      </div>
    </div>
  );
}
