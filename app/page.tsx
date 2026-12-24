import type { Metadata } from "next";
import { SITE_DESCRIPTION, SITE_NAME, absoluteUrl, jsonLd } from "../lib/seo";
import { pageItems } from "../lib/page-data";
import { byPopularity, dealScore, itemPopularity } from "../lib/popularity";
import { itemPreview } from "../lib/item-preview";
import ItemLink from "./components/ItemLink";
import { siteUrl } from "../lib/brand";
import Link from "next/link";
import { claimedDiscount, daysSince, daysSinceLatest, monthlyCost, fmt, fmtDate, groupTotals, latestValid, monthlySaving, priceDrop, topDropOn, type Drop, type Group, type Item } from "../lib/data";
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
import MobileDealReveal from "./components/MobileDealReveal";

// Cached until the scan writes new prices (/api/revalidate); the daily rebuild is a safety net.
export const metadata: Metadata = {
  alternates: { canonical: siteUrl() },
  title: "cheaper.fyi — Singapore price tracker",
  description: SITE_DESCRIPTION,
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    locale: "en_SG",
    url: siteUrl(),
    title: "cheaper.fyi — Singapore price tracker",
    description: SITE_DESCRIPTION,
    images: [{ url: absoluteUrl("/og.png"), width: 1200, height: 630, alt: "cheaper.fyi" }],
  },
  twitter: { card: "summary_large_image", title: "cheaper.fyi — Singapore price tracker", description: SITE_DESCRIPTION, images: [absoluteUrl("/og.png")] },
};

const homeJsonLd = [
  {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url: siteUrl(),
    description: SITE_DESCRIPTION,
    inLanguage: "en-SG",
    potentialAction: {
      "@type": "SearchAction",
      target: { "@type": "EntryPoint", urlTemplate: `${siteUrl()}/search?q={search_term_string}` },
      "query-input": "required name=search_term_string",
    },
  },
  {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE_NAME,
    url: siteUrl(),
    logo: absoluteUrl("/icon.svg"),
  },
];
export const revalidate = 86400;

// Shopper-facing names; GROUP_META keeps the internal/data labels.
const BASKETS: Record<Group, { label: string; desc: string }> = {
  core: { label: "Everyday & recurring costs", desc: "Groceries, household supplies, bills and transport." },
  durables: { label: "Occasional costs", desc: "Appliances, electronics, furniture, fitness and larger occasional expenses." },
  optional: { label: "Household-specific spending", desc: "Children, pets, transport, leisure and other household-specific costs." },
};
const QUICK_SEARCHES = [["🍚", "Rice"], ["🥛", "Milk"], ["🥚", "Eggs"], ["🧋", "Bubble tea"], ["☕", "Coffee"], ["🍗", "Chicken"], ["👶", "Diapers"], ["🧻", "Tissue"], ["🧴", "Shampoo"]];
// The featured drop takes two of the four columns, so six more fill two rows.
const DROPS_SHOWN = 6;
const PROMOS_SHOWN = 4;
const GROUPS = Object.keys(BASKETS) as Group[];

// Prices not re-confirmed for this long are marked so nobody shops on an old price.
const STALE_DAYS = 3;
const byDeal = (a: Drop, b: Drop) => dealScore(b) - dealScore(a) || b.pct - a.pct;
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
  const savingLabel = !drop || drop.saving < 0.01 ? undefined
    : shopPromo ? `${fmt(drop.saving)} off`
    : frequency >= 1 && saving ? `Saves about ${fmt(saving)} a month`
    : `${fmt(drop.saving)} below its recent high`;
  return {
    preview: itemPreview(item, drop),
    id: item.id, src: photo.src, title: photo.title ?? item.name,
    variant: photo.variant ?? (item.unit !== "each" ? item.unit : undefined),
    retailer: (latest.retailer ?? "") + status, price: fmt(drop?.latest ?? latest.price),
    high: drop && fmt(drop.high), pct: drop?.pct,
    saving: savingLabel,
    promo: shopPromo, fixed: item.switchable === "fixed",
    warning: last?.excludeFromDrops ? last.excludeReason ?? "Double-check" : undefined,
    age: age >= STALE_DAYS ? age : undefined,
    usage: monthly !== null && usage && frequency > 0 && frequency !== 1 ? `${usage} · costs ~${fmt(monthly)}/month` : undefined,
  };
}

function ProductCard({ item, drop, shopPromo, sizes }: { item: Item; drop?: Drop; shopPromo?: boolean; sizes?: string }) {
  return <ProductTile card={productTile(item, drop, shopPromo)} sizes={sizes} />;
}

// Fresh counters only, matched to the closest FairPrice product of the same pack size.
const MEAT_SEAFOOD = /\b(fish|salmon|prawn|prawns|shrimp|squid|crab|lobster|mussel|clam|oyster|seafood|chicken|pork|beef|mutton|lamb|duck|sausage|ham|bacon|mince|fillet|steak|groper|grouper|threadfin|pomfret|mackerel|tuna|sotong)\b/i;
const NOT_FRESH_COUNTER = /\b(noodle|noodles|instant|snack|seasoning|flavour|flavor|soup|sauce|biscuit|cracker|chip|bread|bun|cake|paste|canned|sausage|nugget|ball|dumpling|wanton|pastry|rice|porridge|luncheon|burger|patty|stock|roll|skin|spread|cat|dog|pet)\b/i;
const NAME_STOP = new Set(["fresh", "frozen", "chilled", "premium", "singapore", "the", "and", "with", "pack", "family", "value", "original", "whole", "cut", "choice", "quality"]);
function foodTokens(name: string): Set<string> {
  return new Set(name.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length >= 3 && !NAME_STOP.has(w) && !/^\d/.test(w)));
}

function cheaperAtShengSiong(items: Item[]): { item: Item; fair?: number }[] {
  const fair = items.flatMap((item) => {
    const latest = latestValid(item);
    if (!latest || latest.retailer !== "FairPrice" || !MEAT_SEAFOOD.test(item.name) || NOT_FRESH_COUNTER.test(item.name)) return [];
    return [{ item, price: latest.price, unit: item.unit.toLowerCase(), tokens: foodTokens(item.name) }];
  });
  const out: { item: Item; fair?: number }[] = [];
  for (const item of items) {
    const latest = latestValid(item);
    if (!latest || latest.retailer !== "Sheng Siong" || !MEAT_SEAFOOD.test(item.name) || NOT_FRESH_COUNTER.test(item.name)) continue;
    const tokens = foodTokens(item.name);
    const unit = item.unit.toLowerCase();
    let best: { price: number; score: number } | null = null;
    for (const candidate of fair) {
      if (unit !== "each" && candidate.unit !== unit) continue;
      let common = 0;
      for (const token of tokens) if (candidate.tokens.has(token)) common++;
      const score = common / Math.max(1, Math.min(tokens.size, candidate.tokens.size));
      if (common >= 1 && score >= 0.5 && latest.price < candidate.price && (!best || score > best.score || (score === best.score && candidate.price < best.price))) {
        best = { price: candidate.price, score };
      }
    }
    if (best) out.push({ item, fair: best.price });
    else out.push({ item });
  }
  return out.sort((a, b) => {
    if (!a.fair !== !b.fair) return a.fair ? 1 : -1;
    const pa = a.fair ? (a.fair - latestValid(a.item)!.price) / a.fair : -1;
    const pb = b.fair ? (b.fair - latestValid(b.item)!.price) / b.fair : -1;
    return pb - pa || latestValid(b.item)!.price - latestValid(a.item)!.price;
  });
}

function FeaturedDrop({ drop }: { drop: Drop }) {
  const photo = catalogPhoto(drop.item);
  if (!photo) return null;
  return (
    <ItemLink itemName={photo.title ?? drop.item.name} preview={itemPreview(drop.item, drop)} href={`/item/${drop.item.id}`} className="featured-product featured-with-photo" prefetch>
      <div className="featured-photo">
        <ProgressivePhoto src={photo.src} width={240} height={240} sizes="(max-width: 760px) 40vw, 240px" />
        <span className="sticker">{drop.pct.toFixed(0)}%<small>off</small></span>
      </div>
      <div className="featured-price">
        <h3>{photo.title ?? drop.item.name}</h3>
        <p className="item-meta">Checked {fmtDate(latestValid(drop.item)!.observedAt)}</p>
        <div className="featured-prices">
          <span className="price">{fmt(drop.latest)}</span>
          <del>{fmt(drop.high)}</del>
        </div>
        <span className="save-chip">Save {fmt(drop.saving)}</span>
      </div>
    </ItemLink>
  );
}

export default async function Home() {
  const items = (await pageItems()).filter(isPublicProduct);
  const totals = groupTotals(items);
  const reversals = groupReversals(items);
  const confirmed = items.filter(({ history }) => !history.at(-1)?.excludeFromDrops);
  const latestDate = items.map((i) => latestValid(i)?.observedAt).filter(Boolean).sort().pop();
  const moreProducts = items.filter((item) => item.history[0]?.method && latestValid(item)?.retailer !== "Sheng Siong")
    .sort((a, b) => (b.history[0]?.observedAt ?? "").localeCompare(a.history[0]?.observedAt ?? ""))
    .slice(0, 4);
  const shengSiongCheaper = cheaperAtShengSiong(items);

  const drops = confirmed.flatMap((item) => {
    const drop = priceDrop(item);
    return drop && drop.pct >= 1 ? [drop] : [];
  }).sort(byDeal);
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
  // Discounts the seller itself advertises (Lazada strike-through prices, shop
  // shelf offers) are claims, not tracked drops. Keep them in their own section.
  const shopClaims = items.flatMap((item) => {
    if (dropById.has(item.id)) return [];
    const deal = claimedDiscount(item);
    // Absurd strike-through prices (e.g. "S$50 was" for a chocolate bar) are not useful.
    return deal && deal.pct >= 1 && deal.pct <= 70 ? [deal] : [];
  }).filter((deal) => deal.item.latest?.retailer !== "FairPrice");
  const shopDeals = [...promoDrops, ...shopClaims].sort(byDeal);
  const featured = (latestDate && topDropOn(genuineDrops, latestDate, byDeal)) || genuineDrops[0];
  const otherDrops = genuineDrops.filter(drop => drop !== featured);

  const latestAge = latestDate ? Math.max(0, daysSince(latestDate, new Date())) : null;

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(homeJsonLd) }} />
      <MobileDealReveal />
      <section className="intro" aria-labelledby="home-title">
        <div className="hero-copy">
          <h1 id="home-title">Check the price before you buy</h1>
          <p className="intro-description">We track {items.length.toLocaleString("en-SG")} products from Singapore shops, so you can tell a real discount from a pretend one.</p>
          <PriceSearch />
          <div className="quick-links" role="group" aria-label="Popular searches">
            {QUICK_SEARCHES.map(([icon, q]) => <Link key={q} prefetch={false} href={`/search?q=${encodeURIComponent(q)}`}><span aria-hidden>{icon}</span> {q}</Link>)}
          </div>
        </div>
      </section>

      <section id="deals" className="deal-panel">
        <div className="panel-heading">
          <h2 className="sr-only">Price drops</h2>
          {latestDate && (
            <p className={`last-checked${latestAge !== null && latestAge >= STALE_DAYS ? " stale" : ""}`}>
              <span aria-hidden /> Last updated <time dateTime={latestDate}>{fmtDate(latestDate)}</time>
              {latestAge !== null && latestAge > 0 ? ` · ${latestAge}d ago` : ""}
            </p>
          )}
        </div>
        {featured ? (
          <ul className="product-grid">
            <li className="featured-item"><FeaturedDrop drop={featured} /></li>
            {otherDrops.slice(0, DROPS_SHOWN).map(drop => <ProductCard item={drop.item} drop={drop} key={drop.item.id} />)}
          </ul>
        ) : <p className="empty">No verified drops in the past 14 days. <Link href="#alerts">Get alerts →</Link></p>}
        {otherDrops.length > DROPS_SHOWN && (
          <ExpandCards cards={otherDrops.slice(DROPS_SHOWN).map(drop => productTile(drop.item, drop))} />
        )}
      </section>

      {shopDeals.length > 0 && (
        <section id="shop-promos" className="deal-panel">
          <h2>Shop discounts</h2>
          <p className="panel-note">These are the shop’s own claims, including Lazada strike-through prices. We haven’t confirmed the higher price ourselves.</p>
          <ul className="product-grid">
            {shopDeals.slice(0, PROMOS_SHOWN).map(drop => <ProductCard item={drop.item} drop={drop} shopPromo key={drop.item.id} sizes={shopDeals.length === 1 ? SPARSE_CARD_SIZES : undefined} />)}
          </ul>
          {shopDeals.length > PROMOS_SHOWN && (
            <ExpandCards cards={shopDeals.slice(PROMOS_SHOWN).map(drop => productTile(drop.item, drop, true))} />
          )}
        </section>
      )}

      {shengSiongCheaper.length > 0 && (
        <section id="sheng-siong-cheaper" className="deal-panel">
          <h2>Cheaper at Sheng Siong</h2>
          <p className="panel-note">Fish, seafood and meat that cost less than FairPrice — plus fresh picks FairPrice doesn’t carry.</p>
          <ul className="product-grid">
            {shengSiongCheaper.slice(0, 12).map(({ item, fair }) => {
              const latest = latestValid(item)!;
              const photo = catalogPhoto(item, latest);
              if (!photo) return null;
              return (
                <li key={item.id}>
                  <ItemLink itemName={photo.title ?? item.name} preview={itemPreview(item)} href={`/item/${item.id}`} className="product-card">
                    <span className="product-card-photo"><ProgressivePhoto src={photo.src} width={256} height={152} /></span>
                    <div className="product-card-body">
                      <span className="item-name">{photo.title ?? item.name}</span>
                      <span className="item-meta">{fair ? "Sheng Siong · cheaper than FairPrice" : "Sheng Siong · fresh pick"}</span>
                      <div className="product-card-prices"><span className="price">{fmt(latest.price)}</span>{fair && <del>{fmt(fair)}</del>}</div>
                      <span className="monthly-saving">{fair ? `${fmt(fair - latest.price)} cheaper than FairPrice` : "Not tracked at FairPrice"}</span>
                    </div>
                  </ItemLink>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section id="more-supermarkets" className="deal-panel">
        <h2>Flyers</h2>
        <p className="panel-note">This week’s Giant, Prime and 7-Eleven flyer pages.</p>
        <ul className="flyer-grid">
          <li>
            <a href="https://giant.sg/yearend-catalogue" target="_blank" rel="noopener noreferrer">
              <img src="/flyers/giant.webp" alt="Giant year-end savings catalogue" loading="lazy" width="900" height="1273" />
              <span className="flyer-caption"><strong>Giant</strong><span>Year-end savings catalogue ↗</span></span>
            </a>
          </li>
          <li>
            <a href="https://www.primesupermarket.com/advertised-offers/" target="_blank" rel="noopener noreferrer">
              <img src="/flyers/prime.webp" alt="Prime Supermarket advertised offers" loading="lazy" width="900" height="721" />
              <span className="flyer-caption"><strong>Prime Supermarket</strong><span>Advertised offers &amp; weekly flyer ↗</span></span>
            </a>
          </li>
          <li>
            <a href="https://www.7-eleven.com.sg/exciting-offers" target="_blank" rel="noopener noreferrer">
              <img src="/flyers/seven-eleven.webp" alt="7-Eleven exciting offers" loading="lazy" width="750" height="645" />
              <span className="flyer-caption"><strong>7-Eleven</strong><span>Exciting offers &amp; promotions ↗</span></span>
            </a>
          </li>
        </ul>
      </section>

      <ReversalPanel groups={reversals} />
      <MoreReversals groups={reversals} />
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
          Rough monthly costs for {HOUSEHOLD}, based on how often we’d expect you to buy each item.
          Big purchases are spread over how long they last. Only products we track are counted.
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
          const inGroup = items.filter((item) => item.group === group);
          return {
            total: inGroup.length,
            products: byPopularity(inGroup).slice(0, 30).map((item) => {
              const latest = latestValid(item)!;
              const drop = dropById.get(item.id);
              return {
                id: item.id, name: catalogPhoto(item, latest)?.title ?? item.name, price: latest.price, popularity: itemPopularity(item),
                drop: drop?.pct ?? 0, saving: drop ? monthlySaving(drop) : 0, card: <ProductCard item={item} drop={drop} shopPromo={drop && isShopPromo(drop)} key={item.id} />,
              };
            }),
          };
        })(),
      }))} />
      <SubscribeForm />
    </>
  );
}
