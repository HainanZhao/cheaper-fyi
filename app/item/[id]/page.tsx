import { byPopularity } from "../../../lib/popularity";
import { pageItem, pageItems } from "../../../lib/page-data";
import { formatSaving } from "../../../lib/item-preview";
import ItemPrice from "../../components/ItemPrice";
import { cache } from "react";
import type { Metadata } from "next";
import { siteUrl } from "../../../lib/brand";
import { absoluteUrl, jsonLd } from "../../../lib/seo";
import Link from "next/link";
import { notFound } from "next/navigation";
import { comparableHistory, daysSinceLatest, fmt, fmtDate, high30, latestValid, type Obs } from "../../../lib/data";
import { describeSource } from "../../../lib/sources";
import { ALERT_TAGS, tagsFor } from "../../../lib/tags";
import ItemFacts from "../../components/ItemFacts";
import { detailUsage } from "../../../lib/usage";
import { catalogPhoto, isPublicProduct } from "../../../lib/catalog-photos";
import { ProgressivePhoto } from "../../components/ProgressivePhoto";
import SubscribeForm from "../../components/SubscribeForm";

// Cached until the scan writes new prices (/api/revalidate); the daily rebuild is a safety net.
export const revalidate = 86400;

// Prebuilding every product page does not scale past a few thousand items: a
// 10k catalogue made deploys take ~20 minutes. Prebuild the 400 most popular and let the
// rest render on demand — revalidate still caches them after the first visit.
const PREBUILD_PAGES = 400;

export async function generateStaticParams() {
  const items = await pageItems();
  return byPopularity(items.filter(isPublicProduct)).slice(0, PREBUILD_PAGES).map((item) => ({ id: String(item.id) }));
}

const checkTime = new Intl.DateTimeFormat("en-SG", {
  timeZone: "Asia/Singapore", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

const W = 480, H = 200, PL = 92, PR = 12, PT = 16, PB = 30;

function Chart({ hist: all }: { hist: Obs[] }) {
  // Untrusted prices stay in the history list but would flatten the real line, so skip them here.
  const hist = all.filter((h) => !h.excludeFromDrops);
  if (hist.length < 2) return null;
  const t = hist.map((h) => new Date(h.observedAt).getTime());
  const p = hist.map((h) => h.price);
  const [t0, t1] = [Math.min(...t), Math.max(...t)];
  const [lo, hi] = [Math.min(...p), Math.max(...p)];
  const pad = (hi - lo) * 0.2 || hi * 0.1 || 1;
  const [y0, y1] = [Math.max(0, lo - pad), hi + pad];
  const x = (v: number) => (t1 === t0 ? (PL + W - PR) / 2 : PL + ((v - t0) / (t1 - t0)) * (W - PL - PR));
  const y = (v: number) => PT + (1 - (v - y0) / (y1 - y0)) * (H - PT - PB);
  const line = hist.map((h, i) => `${x(t[i]).toFixed(1)},${y(h.price).toFixed(1)}`).join(" ");
  const area = `${line} ${x(t[t.length - 1]).toFixed(1)},${H - PB} ${x(t[0]).toFixed(1)},${H - PB}`;
  const levels = lo === hi ? [lo] : [lo, hi];

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${hist.length} prices from ${fmtDate(hist[0].observedAt)} to ${fmtDate(hist[hist.length - 1].observedAt)}, ranging from ${fmt(lo)} to ${fmt(hi)}`}>
        {levels.map((v) => (
          <g key={v}>
            <line x1={PL} x2={W - PR} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeWidth="2" />
            <text x={PL - 8} y={y(v) + 6} textAnchor="end" fontSize="17" fontWeight="800" fill="var(--muted)">{fmt(v)}</text>
          </g>
        ))}
        <text x={PL} y={H - 6} fontSize="16" fill="var(--muted)">{fmtDate(hist[0].observedAt)}</text>
        <text x={W - PR} y={H - 6} fontSize="16" fill="var(--muted)" textAnchor="end">{fmtDate(hist[hist.length - 1].observedAt)}</text>
        <polygon points={area} fill="var(--tint)" />
        <polyline points={line} fill="none" stroke="var(--save)" strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round" />
        {hist.map((h, i) => (
          <circle key={i} cx={x(t[i])} cy={y(h.price)} r="5" fill="var(--save)" stroke="var(--card)" strokeWidth="2" />
        ))}
      </svg>
      {all.length > hist.length && <figcaption>Some prices didn’t look right, so they’re left off the chart. Details below.</figcaption>}
    </figure>
  );
}

const readProduct = cache(pageItem);

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const item = await readProduct(Number((await params).id));
  if (!item || !isPublicProduct(item)) return { robots: { index: false } };
  const latest = latestValid(item)!;
  const name = catalogPhoto(item, latest)?.title ?? item.name;
  const title = `${name} price history in Singapore | cheaper.fyi`;
  const retailer = latest.retailer ? ` at ${latest.retailer}` : "";
  const description = `${name} costs ${fmt(latest.price)}${retailer} as of ${fmtDate(latest.observedAt)}. See its 30-day price history and get an alert when the price drops.`;
  const url = `${siteUrl()}/item/${item.id}`;
  const photo = catalogPhoto(item, latest);
  const image = photo?.src ? absoluteUrl(photo.src) : absoluteUrl("/og.png");
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      type: "website",
      title,
      description,
      url,
      siteName: "cheaper.fyi",
      locale: "en_SG",
      images: [{ url: image, alt: name }],
    },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const item = await readProduct(Number(id));
  if (!item) notFound();
  const tags = tagsFor(item);
  const latest = latestValid(item);
  const photo = catalogPhoto(item, latest);
  if (!item.latest || !latest || !photo || !isPublicProduct(item)) notFound();
  const high = high30(item);
  const hist = [...comparableHistory(item)].sort((a, b) => a.observedAt.localeCompare(b.observedAt));
  const usage = detailUsage(item.id, item.unit, latest.price);
  const source = describeSource(latest?.retailer, latest?.sourceUrl);
  const pct = latest && high && latest.price < high ? ((high - latest.price) / high) * 100 : null;
  const lowest = hist.filter((h) => !h.excludeFromDrops).reduce<number | null>((m, h) => (m === null || h.price < m ? h.price : m), null);
  const age = daysSinceLatest(item) ?? 0;
  const pageUrl = `${siteUrl()}/item/${item.id}`;
  const productLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: photo.title ?? item.name,
    description: `Price history and current price for ${photo.title ?? item.name} in Singapore, tracked by cheaper.fyi.`,
    category: tags.length ? tags.map((tag) => ALERT_TAGS[tag]).join(" / ") : item.category,
    image: [absoluteUrl(photo.src)],
    sku: `item-${item.id}`,
    offers: {
      "@type": "Offer",
      url: pageUrl,
      price: latest.price.toFixed(2),
      priceCurrency: "SGD",
      availability: "https://schema.org/InStock",
      ...(latest.retailer ? { seller: { "@type": "Organization", name: latest.retailer } } : {}),
    },
  };
  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: siteUrl() },
      { "@type": "ListItem", position: 2, name: photo.title ?? item.name, item: pageUrl },
    ],
  };

  return (
    <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd([productLd, breadcrumbLd]) }} />
    <article className="item-page">
      <Link href="/" className="back">← Back to all prices</Link>

      <div className="hero-item hero-item-photo">
        <div className={`product-photo-frame${photo.tone ? ` tone-${photo.tone}` : ""}`}>
          <ProgressivePhoto className="product-photo" kind="detail" src={photo.src} width={360} height={330} priority alt={photo.title ?? item.name} />
        </div>
        <div>
          <div className="hero-head">
            <div>
              <p className="product-category section-label">{tags.length ? tags.map((tag) => ALERT_TAGS[tag]).join(" · ") : item.category}</p>
              <h1>{photo?.title ?? item.name}</h1>
              {photo?.variant && <p className="product-variant">{photo.variant}</p>}
              {item.switchable === "fixed" && <span className="badge">Fixed — can’t shop around</span>}
            </div>
          </div>
          {latest ? (
            <>
              <ItemPrice price={fmt(latest.price)} retailer={latest.retailer} observedAt={latest.observedAt} age={age} usage={usage}
                saving={item.switchable !== "fixed" && source?.official && high && pct !== null && pct >= 1
                  ? formatSaving(pct, high - latest.price) : undefined} />
              {source?.official && (
                <div><a className="button button-primary cta" href={source.url} target="_blank" rel="noopener noreferrer">Check current price at {latest.retailer ?? "the shop"} <span aria-hidden>↗</span><span className="sr-only"> (opens in a new tab)</span></a></div>
              )}
              {source && !source.official && (
                <p className="source-note">
                  We found this price on <a href={source.url} target="_blank" rel="nofollow noopener noreferrer">{source.host}<span className="sr-only"> (opens in a new tab)</span></a>,
                  not on {latest.retailer ?? "the shop"}’s own website. Check with the shop before you buy.
                </p>
              )}
            </>
          ) : (
            <p className="muted detail-usage">We haven’t found a price we trust yet. We check every morning.</p>
          )}
          <a className="item-alert-link" href="#alerts">Get price-drop alerts <span aria-hidden>↓</span></a>
        </div>
      </div>

      <ItemFacts values={{ high, lowest }} observedAt={latest.observedAt} age={age} />

      {hist.length > 0 && (
        <section className="history">
          <h2>Price history</h2>
          <Chart hist={hist} />
          <ul className="list hist">
            {[...hist].reverse().map((h, i) => (
              <li className="item" key={`${h.observedAt}-${i}`}>
                <span className="item-text">
                  <span className="item-name">{fmtDate(h.observedAt)} · {checkTime.format(new Date(h.observedAt))} SGT</span>
                  {h.method && <span className="item-meta">{h.method === "feed" ? "Retailer feed" : h.method === "menu" ? "Official menu" : "Product page"}</span>}
                  {h.excludeFromDrops && <span className="item-meta">{h.excludeReason}</span>}
                </span>
                <span className={`item-price price${h.excludeFromDrops ? " bad" : ""}`}>{fmt(h.price)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <SubscribeForm key={item.id} item={{ id: item.id, name: photo?.title ?? item.name }} />
    </article>
    </>
  );
}
