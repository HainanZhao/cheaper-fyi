import { pageItems } from "../lib/page-data";
import { itemPreview } from "../lib/item-preview";
import ItemLink from "./components/ItemLink";
import { siteUrl } from "../lib/email";
import Link from "next/link";
import { type Catch, caughtThisWeek, daysSince, daysSinceLatest, monthlyCost, fmt, fmtDate, fmtPct, groupTotals, latestValid, monthlySaving, byMonthlySaving, priceDrop, topDropOn, type Drop, type Group, type Item } from "../lib/data";
import { hasDb } from "../lib/db";
import { groupReversals } from "../lib/reversals";
import ReversalPanel, { MoreReversals } from "./components/ReversalPanel";
import { HOUSEHOLD, perMonth, usageLabel } from "../lib/usage";
import ExpandCards from "./components/ExpandCards";
import { ProductTile, type ProductTileData } from "./components/PriceCards";
import PriceSearch from "./components/PriceSearch";
import SubscribeForm from "./components/SubscribeForm";
import CatalogGroups from "./components/CatalogGroups";
import { catalogPhoto, isPublicProduct } from "../lib/catalog-photos";
import { ProgressivePhoto } from "./components/ProgressivePhoto";

// Cached until the scan writes new prices (/api/revalidate); the daily rebuild is a safety net.
export const metadata = { alternates: { canonical: siteUrl() } };
export const revalidate = 86400;

// Shopper-facing names; GROUP_META keeps the internal/data labels.
const BASKETS: Record<Group, { label: string; desc: string }> = {
  core: { label: "Everyday & recurring costs", desc: "Groceries, household supplies, bills and transport." },
  durables: { label: "Occasional costs", desc: "Appliances, electronics, furniture, fitness and larger occasional expenses." },
  optional: { label: "Household-specific spending", desc: "Children, pets, transport, leisure and other household-specific costs." },
};
const GROUPS = Object.keys(BASKETS) as Group[];

// Prices not re-confirmed for this long are marked so nobody shops on an old price.
const STALE_DAYS = 3;
const SPARSE_CARD_SIZES = "(max-width: 700px) min(260px, calc(100vw - 34px)), 280px";

// Send only display fields for collapsed cards, never whole product histories.
function productTile(item: Item, drop?: Drop, shopPromo = false): ProductTileData {
  const last = item.history.at(-1);
  const latest = latestValid(item)!;
  const photo = catalogPhoto(item, latest)!;
  const monthly = monthlyCost(item);
  const usage = usageLabel(item.id, item.unit);
  const age = daysSinceLatest(item) ?? 0;
  const frequency = perMonth(item.id);
  const days = drop && daysSince(drop.startedAt);
  const status = shopPromo ? " · shop promo" : days && days >= 1 ? ` · dropped ${days}d ago` : drop ? " · dropped today" : "";
  const saving = drop && monthlySaving(drop);
  return {
    preview: itemPreview(item, drop),
    id: item.id, src: photo.src, title: photo.title ?? item.name,
    variant: photo.variant ?? (item.unit !== "each" ? item.unit : undefined),
    retailer: (latest.retailer ?? "") + status, price: fmt(drop?.latest ?? latest.price),
    high: drop && fmt(drop.high), pct: drop?.pct,
    saving: drop && saving && saving >= 0.01
      ? frequency < 1 ? `${fmt(drop.saving)} below the adjusted 30-day high` : `~${fmt(saving)}/month less vs the adjusted 30-day high`
      : undefined,
    fixed: item.switchable === "fixed",
    warning: last?.excludeFromDrops ? last.excludeReason ?? "Double-check" : undefined,
    age: age >= STALE_DAYS ? age : undefined,
    usage: monthly !== null && usage && frequency > 0 && frequency !== 1 ? `${usage} · costs ~${fmt(monthly)}/month` : undefined,
  };
}

function ProductCard({ item, drop, shopPromo, sizes }: { item: Item; drop?: Drop; shopPromo?: boolean; sizes?: string }) {
  return <ProductTile card={productTile(item, drop, shopPromo)} sizes={sizes} />;
}

function CatchCard({ c, sizes }: { c: Catch; sizes?: string }) {
  const photo = catalogPhoto(c.item);
  if (!photo) return null;
  return (
    <li>
      <ItemLink itemName={photo.title ?? c.item.name} preview={itemPreview(c.item, c.realIsSaving ? priceDrop(c.item) : null)} href={`/item/${c.item.id}`} className="product-card catch-card">
        <span className="product-card-photo">
          <ProgressivePhoto src={photo.src} width={256} height={152} sizes={sizes} />
        </span>
        <div className="product-card-body">
          <span className="item-name">{c.item.name}</span>
          <span className="item-meta catch-kind">{c.title}</span>
          <span className="catch-reason">{c.why}</span>
          <span className="product-card-prices">
            <del className="price" aria-label={`Looked like ${fmtPct(c.looked.from, c.looked.to)}`}>{fmtPct(c.looked.from, c.looked.to)}</del>
            <span className="item-meta">{c.real}</span>
          </span>
        </div>
      </ItemLink>
    </li>
  );
}

function FeaturedDrop({ drop }: { drop: Drop }) {
  const photo = catalogPhoto(drop.item);
  if (!photo) return null;
  return (
    <ItemLink itemName={photo.title ?? drop.item.name} preview={itemPreview(drop.item, drop)} href={`/item/${drop.item.id}`} className="featured-product featured-with-photo" prefetch>
      <div className="featured-photo">
        <ProgressivePhoto src={photo.src} width={160} height={160} sizes="(max-width: 520px) 92px, 160px" />
      </div>
      <div className="featured-price">
        <p className="section-label">↓ {drop.pct.toFixed(0)}% off</p>
        <h3>{photo.title ?? drop.item.name}</h3>
        <p className="item-meta">Checked {fmtDate(latestValid(drop.item)!.observedAt)}</p>
        <div className="featured-prices">
          <span className="price">{fmt(drop.latest)}</span>
          <del>{fmt(drop.high)}</del>
        </div>
        <span className="save-chip">Save {fmt(drop.saving)}</span>
        <span className="preview-arrow" aria-hidden>→</span>
      </div>
    </ItemLink>
  );
}

export default async function Home() {
  const items = (await pageItems()).filter(isPublicProduct);
  const totals = groupTotals(items);
  const reversals = groupReversals(items);
  const caught = caughtThisWeek(items);
  const caughtIds = new Set(caught.map(({ item }) => item.id));
  const confirmed = items.filter(({ id, history }) => !caughtIds.has(id) && !history.at(-1)?.excludeFromDrops);
  const latestDate = items.map((i) => latestValid(i)?.observedAt).filter(Boolean).sort().pop();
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
  const featured = (latestDate && topDropOn(genuineDrops, latestDate)) || genuineDrops[0];
  const otherDrops = genuineDrops.filter(drop => drop !== featured);

  const latestAge = latestDate ? Math.max(0, daysSince(latestDate, new Date())) : null;

  return (
    <>
      <section className="intro intro-with-gallery" aria-labelledby="home-title">
        <div className="hero-copy">
          <p className="section-label hero-label"><span aria-hidden>🇸🇬</span> Singapore price tracker</p>
          <h1 id="home-title">Check the price <span>before you buy.</span></h1>
          <p className="intro-description">Search Singapore prices, check 30-day price history and spot discounts that only look like deals.</p>
          <PriceSearch />
          <div className="quick-links">Try {["Rice", "Milk", "Eggs", "Coffee"].map(q => <Link key={q} prefetch={false} href={`/search?q=${q}`}>{q}</Link>)}</div>
        </div>
        <img className="basket-art" alt="" src="/basket.webp" width="1080" height="720" fetchPriority="high"
          srcSet="/basket-small.webp 600w, /basket.webp 1080w" sizes="(max-width: 760px) min(80vw, 340px), min(47vw, 552px)" />
      </section>

      <div className="highlights">
        <section id="deals" className="watch">
          <h2><svg aria-hidden viewBox="0 0 24 24"><path d="M2 5l8 8 4-4 8 9m-9 0h9V9" /></svg>Real Price Drops</h2>
          {featured && <FeaturedDrop drop={featured} />}
          {!featured && <p className="empty">No verified drops in the past 14 days. <Link href="#alerts">Get alerts →</Link></p>}
          {otherDrops.length > 0 && <p className="empty"><a href="#other-drops">Browse more real drops ↓</a></p>}
          <details>
            <summary>What counts as a real drop?</summary>
            We compare prices recorded at the same shop over 30 days. We exclude short spikes and compare feed prices separately from product page prices. Shop promos appear separately.
          </details>
          {latestDate && (
            <p className={`last-checked${latestAge !== null && latestAge >= STALE_DAYS ? " stale" : ""}`}>
              <span aria-hidden /> Last updated <time dateTime={latestDate}>{fmtDate(latestDate)}</time>
              {latestAge !== null && latestAge > 0 ? ` · ${latestAge}d ago` : ""}
            </p>
          )}
        </section>
        <ReversalPanel groups={reversals} />
      </div>
      <MoreReversals groups={reversals} />
      {[
        { id: "other-drops", title: "More real price drops", listedDrops: otherDrops },
        { id: "shop-promos", title: "Shop promos", listedDrops: promoDrops },
      ].map(({ id, title, listedDrops }) => listedDrops.length > 0 && (
        <section key={id} id={id} className="deal-panel">
          <h2>{title}</h2>
          {id === "shop-promos" && <p className="panel-note">These discounts are advertised by the retailer.</p>}
          <ul className="product-grid">
            {listedDrops.slice(0, 12).map(drop => (
              <ProductCard item={drop.item} drop={drop} shopPromo={isShopPromo(drop)} key={drop.item.id} sizes={listedDrops.length === 1 ? SPARSE_CARD_SIZES : undefined} />
            ))}
          </ul>
          {listedDrops.length > 12 && (
            <ExpandCards cards={listedDrops.slice(12).map(drop => productTile(drop.item, drop, isShopPromo(drop)))} />
          )}
        </section>
      ))}

      {caught.length > 0 && (
        <section className="deal-panel catch-panel" aria-labelledby="catches-title">
          <div className="panel-heading">
            <span className="panel-mark" aria-hidden>!</span>
            <h2 id="catches-title">Deals to double-check</h2>
          </div>
          <ul className="product-grid">
            {caught.slice(0, 3).map((c) => <CatchCard c={c} key={c.item.id} sizes={caught.length === 1 ? SPARSE_CARD_SIZES : undefined} />)}
          </ul>
          {caught.length > 3 && (
            <details className="pending">
              <summary>{caught.length - 3} more</summary>
              <ul className="product-grid">
                {caught.slice(3).map((c) => <CatchCard c={c} key={c.item.id} sizes={caught.length === 4 ? SPARSE_CARD_SIZES : undefined} />)}
              </ul>
            </details>
          )}
        </section>
      )}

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
          Illustrative monthly estimates for {HOUSEHOLD}, using assumed purchase frequencies.
          Durable items are spread over their expected lifespans, so these are budgeting estimates,
          not actual cash spending. Totals cover only the tracked products listed here.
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
              drop: drop?.pct ?? 0, saving: drop ? monthlySaving(drop) : 0, card: <ProductCard item={item} drop={drop} shopPromo={drop && isShopPromo(drop)} key={item.id} />,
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
