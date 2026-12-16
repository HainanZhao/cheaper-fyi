import { fmtDate } from "../../lib/format";

export type ItemPriceData = {
  price?: string;
  retailer?: string | null;
  observedAt?: string | null;
  age?: number;
  usage?: string;
  saving?: string;
};

// The card's last observation is useful while the detail route refreshes it.
export default function ItemPrice({ price, retailer, observedAt, age = 0, usage, saving }: ItemPriceData) {
  return (
    <>
      <div className="hero-price">
        {price
          ? <span className="now price">{price}</span>
          : <span className="now price skeleton skeleton-price" aria-hidden="true">S$—.——</span>}
        {retailer && <span className="per">at {retailer}</span>}
      </div>
      {observedAt ? (
        <p className="price-checked">
          Price checked <time dateTime={observedAt}>{fmtDate(observedAt)}</time>{age > 0 ? ` · ${age}d ago` : ""}
        </p>
      ) : <p className="price-checked skeleton" aria-hidden="true">Price checked</p>}
      {usage && <p className="item-usage detail-usage">{usage}</p>}
      {saving && <span className="save-chip">{saving}</span>}
    </>
  );
}
