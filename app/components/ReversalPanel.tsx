import { itemPreview } from "../../lib/item-preview";
import { archivedReversal, type ReversalGroup } from "../../lib/reversals";
import { catalogPhoto } from "../../lib/catalog-photos";
import ExpandCards from "./ExpandCards";
import { ReversalTile, type ReversalTileData } from "./PriceCards";

function reversalTile({ item, events }: ReversalGroup): ReversalTileData {
  const photo = catalogPhoto(item);
  return {
    preview: itemPreview(item),
    id: item.id, src: photo?.src, title: photo?.title ?? item.name,
    retailer: events[0].before.retailer, count: events.length,
    events: events.slice(0, 3).map(({ before, peak, after, days }) => ({
      before: { price: before.price }, peak: { price: peak.price },
      after: { price: after.price, observedAt: after.observedAt }, days,
    })),
  };
}

export default function ReversalPanel({ groups }: { groups: ReversalGroup[] }) {
  const count = groups.reduce((sum, group) => sum + group.events.length, 0);
  return (
    <section id="reversals" className="watch">
      <h2><svg aria-hidden viewBox="0 0 24 24"><path d="M2 18h4l5-13 5 13h6M18 14l4 4-4 4" /></svg>Price reversals</h2>
      {count ? (
        <>
          <p className="reversal-count">{count} {count === 1 ? "reversal" : "reversals"} across {groups.length} {groups.length === 1 ? "product" : "products"} in 30 days</p>
          <ReversalTile card={reversalTile(groups[0])} />
        </>
      ) : (
        <>
          <p className="reversal-count">No matches in 30 days · Archived case from December 2026</p>
          <ReversalTile card={reversalTile(archivedReversal())} archived />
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
        {groups.slice(1, 4).map(group => <ReversalTile key={group.item.id} card={reversalTile(group)} />)}
      </div>
      {groups.length > 4 && (
        <ExpandCards kind="reversals" cards={groups.slice(4).map(reversalTile)} />
      )}
    </section>
  );
}
