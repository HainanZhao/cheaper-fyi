import Link from "next/link";
import { fmt, fmtDate, type Item, type Reversal } from "../../lib/data";

export function ReversalTrace({ event }: { event?: Reversal }) {
  const before = event?.before.price ?? 10;
  const peak = event?.peak.price ?? 15;
  const after = event?.after.price ?? 10;
  const days = event?.days ?? 2;
  return (
    <>
      <div className="trace">
        <span>Before<strong>{fmt(before)}</strong></span>
        <svg aria-hidden viewBox="0 0 60 30"><path d="M1 28H19L40 3H59" /></svg>
        <span>Peak<strong>{fmt(peak)}</strong></span>
        <svg aria-hidden viewBox="0 0 60 30"><path d="M1 3H19L40 28H59" /></svg>
        <span>After {days}d<strong>{fmt(after)}</strong></span>
      </div>
      <p>A {Math.round((1 - after / peak) * 100)}% drop from the peak. {after === before ? "Back to the original price." : `${fmt(Math.abs(before - after))} ${after < before ? "below" : "above"} the original price.`}</p>
    </>
  );
}

export default function ReversalPanel({ events }: { events: { item: Item; event: Reversal }[] }) {
  return (
    <section id="reversals" className="watch">
      <h2><svg aria-hidden viewBox="0 0 24 24"><path d="M2 18h4l5-13 5 13h6M18 14l4 4-4 4" /></svg>Price reversals</h2>
      {events.length ? events.slice(0, 1).map(({ item, event }) => (
        <Link className="trace-card" key={item.id} href={`/item/${item.id}`} prefetch={false}>
          <strong>{item.name} ↗</strong>
          <small>{event.before.retailer} · {fmtDate(event.before.observedAt)} – {fmtDate(event.after.observedAt)}</small>
          <ReversalTrace event={event} />
        </Link>
      )) : (
        <div className="trace-card">
          <div className="example"><strong>How a short spike can mislead</strong><span>Example</span></div>
          <ReversalTrace />
          <small>No matching price reversals in the last 30 days.</small>
        </div>
      )}
      {events.length > 1 && (
        <details>
          <summary>See {events.length - 1} more</summary>
          {events.slice(1).map(({ item, event }) => (
            <Link className="item" key={item.id} href={`/item/${item.id}`} prefetch={false}>
              {item.name} · {fmt(event.before.price)} → {fmt(event.peak.price)} → {fmt(event.after.price)}
            </Link>
          ))}
        </details>
      )}
      <details>
        <summary>How we spot a reversal</summary>
        We look for a rise of at least 5% on the same product page, followed within 1–3 days by a return to within 1% of the original price or lower. We require daily checks and exclude the spike from savings. Prices alone can’t tell us why they changed.
      </details>
    </section>
  );
}
