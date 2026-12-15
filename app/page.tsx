import Link from "next/link";
import { type Catch, caughtThisWeek, daysSince, daysSinceLatest, monthlyCost, fmt, fmtDate, fmtPct, loadItems, groupTotals, latestValid, monthlySaving, byMonthlySaving, priceDrop, topDropOn, type Drop, type Group, type Item } from "../lib/data";
import { hasDb } from "../lib/db";
import { ALERT_TAGS, tagsFor } from "../lib/tags";
import { HOUSEHOLD, perMonth, usageLabel } from "../lib/usage";
import PriceSearch from "./components/PriceSearch";
import SubscribeForm from "./components/SubscribeForm";
import CatalogGroups from "./components/CatalogGroups";
import { catalogPhoto, isPublicProduct, PHOTO_SIZES } from "../lib/catalog-photos";
import { ProgressivePhoto } from "./components/ProgressivePhoto";

// Cached until the scan writes new prices (/api/revalidate); the daily rebuild is a safety net.
export const revalidate = 86400;

// Shopper-facing names; GROUP_META keeps the internal/data labels.
const BASKETS: Record<Group, { label: string; desc: string }> = {
  core: { label: "Monthly shopping", desc: "Groceries, household supplies, bills and transport." },
  durables: { label: "Occasional purchases", desc: "Appliances, electronics, furniture and fitness equipment." },
  optional: { label: "Optional spending", desc: "Baby supplies, pets, stationery and drinks." },
};
const GROUPS = Object.keys(BASKETS) as Group[];

// Prices not re-confirmed for this long are marked so nobody shops on an old price.
const STALE_DAYS = 3;

function ProductCard({ item, drop, shopPromo = false, prefetch = false, priority = false }: { item: Item; drop?: Drop; shopPromo?: boolean; prefetch?: boolean; priority?: boolean }) {
  const last = item.history.at(-1);
  const latest = latestValid(item);
  const photo = catalogPhoto(item, latest);
  if (!photo || !latest) return null;
  const monthly = monthlyCost(item);
  const usage = usageLabel(item.id, item.unit);
  const age = daysSinceLatest(item) ?? 0;
  const price = drop?.latest ?? latest.price;
  const pct = drop?.pct;
  return (
    <li>
      <Link href={`/item/${item.id}`} className="product-card" prefetch={prefetch}>
        <span className="product-card-photo">
          <ProgressivePhoto src={photo.src} width={256} height={152} priority={priority} />
        </span>
        <div className="product-card-body">
          <span className="item-name">{photo.title ?? item.name}</span>
          <span className="item-meta">
            {latest.retailer ?? item.latest?.retailer}
            {shopPromo ? " · shop promo" : drop && daysSince(drop.startedAt) >= 1 ? ` · dropped ${daysSince(drop.startedAt)}d ago` : drop ? " · dropped today" : ""}
          </span>
          <div className="product-card-prices">
            <span className="price">{fmt(price)}</span>
            {drop && <del>{fmt(drop.high)}</del>}
            {pct !== undefined && pct >= 1 && <span className="down">↓ {pct.toFixed(0)}%</span>}
          </div>
          {drop && <SavingLine drop={drop} />}
          {item.switchable === "fixed" && <span className="badge" title="You can’t shop around for this one">Fixed</span>}
          {last?.excludeFromDrops && <span className="badge warn" title={last.excludeReason}>Double-check</span>}
          {age >= STALE_DAYS && <span className="badge warn" title="We couldn’t confirm this price recently">{age} days old</span>}
          {monthly !== null && usage && perMonth(item.id) > 0 && perMonth(item.id) !== 1 && (
            <span className="item-usage">{usage} · {fmt(monthly)} a month</span>
          )}
        </div>
      </Link>
    </li>
  );
}

// One-off purchases are spread over their lifespan, so a big discount can be a small monthly saving.
function SavingLine({ drop }: { drop: Drop }) {
  const monthly = monthlySaving(drop);
  if (monthly < 0.01) return null;
  const perMonthCount = perMonth(drop.item.id);
  return (
    <span className="monthly-saving">
      {perMonthCount < 1 ? `Save ${fmt(drop.saving)} · ~${fmt(monthly)} a month over its life` : `Saves ~${fmt(monthly)} a month`}
    </span>
  );
}

function CatchCard({ c }: { c: Catch }) {
  const photo = catalogPhoto(c.item);
  if (!photo) return null;
  return (
    <li>
      <Link href={`/item/${c.item.id}`} className="product-card catch-card" title={c.why}>
        <span className="product-card-photo">
          <ProgressivePhoto src={photo.src} width={256} height={152} />
        </span>
        <div className="product-card-body">
          <span className="item-name">{c.item.name}</span>
          <span className="item-meta catch-kind">{c.title}</span>
          <span className="product-card-prices">
            <del className="price" aria-label={`Looked like ${fmtPct(c.looked.from, c.looked.to)}`}>{fmtPct(c.looked.from, c.looked.to)}</del>
            <span className="item-meta">{c.real}</span>
          </span>
        </div>
      </Link>
    </li>
  );
}

function FeaturedDrop({ drop }: { drop: Drop }) {
  const photo = catalogPhoto(drop.item);
  if (!photo) return null;
  return (
    <Link href={`/item/${drop.item.id}`} className="featured-product featured-with-photo" prefetch>
      <div className="featured-photo">
        <ProgressivePhoto src={photo.src} width={544} height={328} sizes={`(max-width: 700px) ${PHOTO_SIZES}, 46vw`} priority />
      </div>
      <div className="featured-price">
        <p className="section-label">Top price drop</p>
        <h2>{photo.title ?? drop.item.name}</h2>
        <p className="item-meta">{drop.item.latest?.retailer}</p>
        <div className="featured-prices">
          <span className="price">{fmt(drop.latest)}</span>
          <del>{fmt(drop.high)}</del>
        </div>
        <span className="save-chip">↓ {drop.pct.toFixed(0)}% · Save {fmt(drop.saving)} against the 30-day high</span>
        <span className="preview-arrow" aria-hidden>↗</span>
      </div>
    </Link>
  );
}

export default async function Home() {
  const items = (await loadItems()).filter(isPublicProduct);
  const totals = groupTotals(items);
  const caught = caughtThisWeek(items);
  const caughtIds = new Set(caught.map(({ item }) => item.id));
  const confirmed = items.filter(({ id, history }) => !caughtIds.has(id) && !history.at(-1)?.excludeFromDrops);
  const latestDate = items.map((i) => i.history.at(-1)?.observedAt).filter(Boolean).sort().pop();
  const moreProducts = items.filter((item) => item.history[0]?.method)
    .sort((a, b) => (b.history[0]?.observedAt ?? "").localeCompare(a.history[0]?.observedAt ?? ""))
    .slice(0, 6);

  const drops = confirmed.flatMap((item) => {
    const drop = priceDrop(item);
    return drop && drop.pct >= 1 ? [drop] : [];
  }).sort(byMonthlySaving);
  // FairPrice's "Buy 1 @ $x" shelf promos are the shop's own claim, not a price
  // history drop, so they stay out of the Real price drops board entirely.
  // Only recent drops belong on the board; a price that fell a week ago is old news.
  const FRESH_DAYS = 14;
  const freshDrops = drops.filter((drop) => daysSince(drop.startedAt) <= FRESH_DAYS);
  const dropById = new Map(freshDrops.map((drop) => [drop.item.id, drop]));
  // FairPrice's own "Buy 1 @ $x" shelf promos are the shop's claim, not a price
  // history drop, so they never reach the board or the featured slot.
  const isShopPromo = (drop: Drop) => {
    const latest = drop.item.history.at(-1);
    const claim = latest?.regularPrice !== undefined && Math.abs((latest.regularPrice ?? 0) - drop.high) < 0.01;
    return claim || /^Buy 1\s+.+\s@\s*\$/i.test(latest?.note ?? "");
  };
  const genuineDrops = freshDrops.filter((drop) => !isShopPromo(drop));
  const promoDrops = freshDrops.filter(isShopPromo);
  // Show both, but real history drops first; promos are labelled on the card and
  // never win the featured slot.
  const boardDrops = [...genuineDrops, ...promoDrops].sort(byMonthlySaving);
  dropById.clear();
  for (const drop of boardDrops) dropById.set(drop.item.id, drop);
  // No fallback to shop promos: if the only "drops" today are the shop's own
  // shelf discounts, the hero stays without a featured product.
  const featured = latestDate ? topDropOn(genuineDrops, latestDate) : undefined;

  return (
    <>
      <section className={`intro${featured ? " intro-with-gallery" : ""}`} aria-labelledby="home-title">
        <div className="hero-copy">
          <p className="section-label hero-label">Singapore price tracker</p>
          <h1 id="home-title">Check the price <span>before you buy.</span></h1>
          <p className="intro-description">
            See the latest price we’ve found and compare it with what the same shop charged over the past 30 days.
          </p>
          <PriceSearch products={items.flatMap((item) => {
            const latest = latestValid(item);
            return latest ? [{
              id: item.id, name: item.name, category: [item.category, ...tagsFor(item).map((tag) => ALERT_TAGS[tag])].join(" "),
              price: fmt(latest.price),
            }] : [];
          })} />
          {latestDate && <p className="last-checked"><span aria-hidden /> Prices checked <time dateTime={latestDate}>{fmtDate(latestDate)}</time></p>}
        </div>
        {featured && <FeaturedDrop drop={featured} />}
      </section>

      <div className={`deal-board${caught.length === 0 ? " deal-board-single" : ""}`}>
        <section className="deal-panel" id="deals" aria-labelledby="deals-title">
          <div className="panel-heading">
            <span className="panel-mark" aria-hidden>↘</span>
            <h2 id="deals-title">Real price drops</h2>
          </div>
          {boardDrops.length ? (
            <ul className="product-grid">
              {boardDrops.map((drop, index) => (
                <ProductCard item={drop.item} drop={drop} shopPromo={isShopPromo(drop)} key={drop.item.id}
                  prefetch={index < 3 ? true : undefined} priority={index < 4} />
              ))}
            </ul>
          ) : <p className="empty">No verified price drops right now.</p>}
        </section>

        {caught.length > 0 && (
          <section className="deal-panel catch-panel" aria-labelledby="catches-title">
            <div className="panel-heading">
              <span className="panel-mark" aria-hidden>!</span>
              <h2 id="catches-title">Deals to double-check</h2>
            </div>
            <ul className="product-grid">
              {caught.slice(0, 3).map((c) => <CatchCard c={c} key={c.item.id} />)}
            </ul>
            {caught.length > 3 && (
              <details className="pending">
                <summary>{caught.length - 3} more</summary>
                <ul className="product-grid">
                  {caught.slice(3).map((c) => <CatchCard c={c} key={c.item.id} />)}
                </ul>
              </details>
            )}
          </section>
        )}
      </div>

      {moreProducts.length > 0 && (
        <section className="catalog-shelf" aria-labelledby="new-products-title">
          <h2 id="new-products-title">Newly tracked products</h2>
          <ul className="product-grid">
            {moreProducts.map((item) => <ProductCard item={item} key={item.id} />)}
          </ul>
        </section>
      )}

      <section className="baskets-section" id="baskets">
        <h2>What things cost</h2>
        <p className="lede">
          What it costs a month for {HOUSEHOLD}, based on how often you buy each thing. Big items
          are spread over the years they last, so a new washer doesn’t swamp the grocery bill.
          These totals cover the products listed here.
        </p>
        <div className="baskets">
          {GROUPS.map((g) => (
            <a href={`#${g}`} className={`basket${g === "core" ? " main" : ""}`} key={g}>
              <span className="label">{BASKETS[g].label}</span>
              <span className="total price">{fmt(totals[g].total)}<small> /month</small></span>
              <span className="count">{totals[g].priced} of {totals[g].count} items priced</span>
              <span className="basket-arrow" aria-hidden>↘</span>
            </a>
          ))}
        </div>
        {!hasDb() && <p className="note">Showing prices from 10 Dec 2026 while daily updates are being switched on.</p>}
      </section>

      <CatalogGroups groups={GROUPS.map((group) => ({
        id: group,
        label: BASKETS[group].label,
        description: BASKETS[group].desc,
        monthlyTotal: fmt(totals[group].total),
        ...(() => {
          const inGroup = items.filter((item) => item.group === group).flatMap((item) => {
            const latest = latestValid(item);
            if (!latest) return [];
            const drop = dropById.get(item.id);
            return [{
              id: item.id, name: catalogPhoto(item, latest)?.title ?? item.name, price: latest.price,
              drop: drop?.pct ?? 0, saving: drop ? monthlySaving(drop) : 0, card: <ProductCard item={item} drop={drop} key={item.id} />,
            }];
          });
          const sorted = inGroup.toSorted((a, b) => b.saving - a.saving || b.drop - a.drop || a.name.localeCompare(b.name));
          return { total: sorted.length, products: sorted.slice(0, 30) };
        })(),
      }))} />
      <SubscribeForm />
    </>
  );
}
