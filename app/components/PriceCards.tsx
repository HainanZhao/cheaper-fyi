import type { ItemPreview } from "./ItemSkeleton";
import ItemLink from "./ItemLink";
import { fmt, fmtDate } from "../../lib/format";
import { ProgressivePhoto } from "./ProgressivePhoto";

export type ProductTileData = {
  id: number; src: string; title: string; variant?: string; retailer: string;
  price: string; high?: string; pct?: number; saving?: string;
  preview?: ItemPreview; promo?: boolean; fixed: boolean; warning?: string; age?: number; usage?: string;
};

export function ProductTile({ card, sizes }: { card: ProductTileData; sizes?: string }) {
  return (
    <li>
      <ItemLink itemName={card.title} preview={card.preview} href={`/item/${card.id}`} className="product-card" prefetch={false}>
        <span className="product-card-photo">
          <ProgressivePhoto src={card.src} width={256} height={152} sizes={sizes} alt={card.title} />
          {card.pct !== undefined && card.pct >= 1 && (
            <span className={`sticker${card.promo ? " sticker-promo" : ""}`}>{card.pct.toFixed(0)}%<small>off</small></span>
          )}
        </span>
        <div className="product-card-body">
          <span className="item-name">{card.title}</span>
          {card.variant && <span className="item-meta">{card.variant}</span>}
          <span className="item-meta">{card.retailer}</span>
          <div className="product-card-prices">
            <span className="price">{card.price}</span>
            {card.high && <del>{card.high}</del>}
          </div>
          {card.saving && <span className="monthly-saving">{card.saving}</span>}
          {card.fixed && <span className="badge" title="You can’t shop around for this one">Fixed</span>}
          {card.warning && <span className="badge warn" title={card.warning}>Double-check</span>}
          {card.age !== undefined && <span className="badge warn" title="We couldn’t confirm this price recently">{card.age} days old</span>}
          {card.usage && <span className="item-usage">{card.usage}</span>}
        </div>
      </ItemLink>
    </li>
  );
}

type Reversal = {
  before: { price: number }; peak: { price: number };
  after: { price: number; observedAt: string }; days: number;
};

export type ReversalTileData = {
  id: number; title: string; src?: string; retailer?: string | null; count: number; latest: Reversal; preview?: ItemPreview;
};

function ReversalTrace({ event }: { event: Reversal }) {
  const { before: { price: before }, peak: { price: peak }, after: { price: after }, days } = event;
  return (
    <>
      <div className="trace">
        <span>Before<strong>{fmt(before)}</strong></span>
        <svg aria-hidden viewBox="0 0 60 30"><path d="M1 28H19L40 3H59" /></svg>
        <span>Peak<strong>{fmt(peak)}</strong></span>
        <svg aria-hidden viewBox="0 0 60 30"><path d="M1 3H19L40 28H59" /></svg>
        <span>{days ? `After ${days}d` : "Same day"}<strong>{fmt(after)}</strong></span>
      </div>
      <p>{Math.round((1 - after / peak) * 100)}% off the peak. {after === before ? <strong>Back to the original price. No savings.</strong> : `${fmt(Math.abs(before - after))} ${after < before ? "below" : "above"} the original price.`}</p>
    </>
  );
}

export function ReversalTile({ card, archived = false, featured = false }: {
  card: ReversalTileData; archived?: boolean; featured?: boolean;
}) {
  const { id, title, src, latest, retailer, count, preview } = card;
  const change = Math.round(latest.after.price * 100) - Math.round(latest.before.price * 100);
  return (
    <ItemLink itemName={title} preview={preview} className={featured ? "trace-card" : "reversal-tile"}
      href={archived ? "https://www.cheaper.fyi/item/14781" : `/item/${id}`} prefetch={false}>
      <div className="reversal-product">
        {src && <ProgressivePhoto src={src} width={60} height={60} sizes="60px" alt={title} />}
        <div>
          <strong title={title}>{title}</strong>
          <small>{retailer} · {fmtDate(latest.after.observedAt)}</small>
        </div>
      </div>
      {featured ? (
        <>
          <ReversalTrace event={latest} />
          {count > 1 && <small>View all {count} reversals in price history →</small>}
        </>
      ) : (
        <>
          <dl className="reversal-prices">
            <div><dt>Before</dt><dd>{fmt(latest.before.price)}</dd></div>
            <div><dt>Peak</dt><dd>{fmt(latest.peak.price)}</dd></div>
            <div><dt>{latest.days ? `After ${latest.days}d` : "Same day"}</dt><dd>{fmt(latest.after.price)}</dd></div>
          </dl>
          <div className="reversal-outcome">
            <strong>{change === 0 ? "No savings" : `${fmt(Math.abs(change) / 100)} ${change < 0 ? "less" : "more"} than before`}</strong>
            <span>{count} {count === 1 ? "reversal" : "reversals"} <span aria-hidden>→</span></span>
          </div>
        </>
      )}
    </ItemLink>
  );
}
