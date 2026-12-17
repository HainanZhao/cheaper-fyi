import { itemPreview } from "../../lib/item-preview";
import { archivedReversal, type ReversalGroup } from "../../lib/reversals";
import { catalogPhoto } from "../../lib/catalog-photos";
import ReversalGrid from "./ReversalGrid";
import { ReversalTile, type ReversalTileData } from "./PriceCards";

function reversalTile({ item, events }: ReversalGroup): ReversalTileData {
  const photo = catalogPhoto(item);
  const { before, peak, after, days } = events[0];
  return {
    preview: itemPreview(item),
    id: item.id, src: photo?.src, title: photo?.title ?? item.name,
    retailer: before.retailer, count: events.length,
    latest: {
      before: { price: before.price }, peak: { price: peak.price },
      after: { price: after.price, observedAt: after.observedAt }, days,
    },
  };
}

export default function ReversalPanel({ groups }: { groups: ReversalGroup[] }) {
  const count = groups.reduce((sum, group) => sum + group.events.length, 0);
  return (
    <section id="reversals" className="watch">
      <h2>Price reversals</h2>
      <p className="panel-note">The price went up, then came straight back down. Compare with the price before the jump, not the peak.</p>
      {count ? (
        <>
          <p className="reversal-count">{count} {count === 1 ? "reversal" : "reversals"} across {groups.length} {groups.length === 1 ? "product" : "products"} in 30 days</p>
          <ReversalTile featured card={reversalTile(groups[0])} />
        </>
      ) : (
        <>
          <p className="reversal-count">No matches in 30 days · Archived case from December 2026</p>
          <ReversalTile featured card={reversalTile(archivedReversal())} archived />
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
  return <ReversalGrid cards={groups.slice(1).map(reversalTile)} />;
}
