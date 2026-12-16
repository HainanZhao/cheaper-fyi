import Link from "next/link";
import { fmt, fmtDate, type Reversal } from "../../lib/data";
import { archivedReversal, type ReversalGroup } from "../../lib/reversals";
import { catalogPhoto } from "../../lib/catalog-photos";
import { ProgressivePhoto } from "./ProgressivePhoto";

export function ReversalTrace({ event }: { event: Reversal }) {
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

function ReversalCard({ group: { item, events }, archived = false }: { group: ReversalGroup; archived?: boolean }) {
  const photo = catalogPhoto(item);
  const [latest, ...earlier] = events;
  return (
    <Link className="trace-card" href={archived ? "https://www.cheaper.fyi/item/14781" : `/item/${item.id}`} prefetch={false}>
      <div className="reversal-product">
        {photo && <ProgressivePhoto src={photo.src} width={60} height={60} sizes="60px" />}
        <div>
          <strong>{photo?.title ?? item.name} ↗</strong>
          <small>{latest.before.retailer} · {fmtDate(latest.after.observedAt)}</small>
        </div>
      </div>
      <ReversalTrace event={latest} />
      {earlier.slice(0, 2).map(event => (
        <div className="prior-reversal" key={event.after.observedAt}>
          <small>{fmtDate(event.after.observedAt)}</small>
          <strong>{fmt(event.before.price)} → {fmt(event.peak.price)} → {fmt(event.after.price)}</strong>
        </div>
      ))}
      {earlier.length > 2 && <small>View all {events.length} reversals in price history →</small>}
    </Link>
  );
}

export default function ReversalPanel({ groups }: { groups: ReversalGroup[] }) {
  const count = groups.reduce((sum, group) => sum + group.events.length, 0);
  return (
    <section id="reversals" className="watch">
      <h2><svg aria-hidden viewBox="0 0 24 24"><path d="M2 18h4l5-13 5 13h6M18 14l4 4-4 4" /></svg>Price reversals</h2>
      {count ? (
        <>
          <p className="reversal-count">{count} {count === 1 ? "reversal" : "reversals"} across {groups.length} {groups.length === 1 ? "product" : "products"} in 30 days</p>
          <ReversalCard group={groups[0]} />
        </>
      ) : (
        <>
          <p className="reversal-count">No matches in 30 days · Archived case from December 2026</p>
          <ReversalCard group={archivedReversal()} archived />
        </>
      )}
      <details>
        <summary>How we spot a reversal</summary>
        We look for a rise of at least 5% on the same product page, followed the same day or within 3 days by a return to within 1% of the original price or lower. We require daily checks and exclude spikes from savings. Differences between a retailer’s feed and its product page can also cause this pattern. Prices alone can’t tell us why they changed.
      </details>
    </section>
  );
}

export function MoreReversals({ groups }: { groups: ReversalGroup[] }) {
  if (groups.length < 2) return null;
  return (
    <section className="more-reversals">
      <h2>More price reversals</h2>
      <div className="reversal-grid">
        {groups.slice(1, 4).map(group => <ReversalCard key={group.item.id} group={group} />)}
      </div>
      {groups.length > 4 && (
        <details className="pending">
          <summary>See {groups.length - 4} more products</summary>
          {groups.slice(4).map(({ item, events }) => (
            <Link className="item prior-reversal" key={item.id} href={`/item/${item.id}`} prefetch={false}>
              <span>{item.name} · {events[0].before.retailer} · {fmtDate(events[0].after.observedAt)}</span>
              <strong>{fmt(events[0].before.price)} → {fmt(events[0].peak.price)} → {fmt(events[0].after.price)}</strong>
            </Link>
          ))}
        </details>
      )}
    </section>
  );
}
