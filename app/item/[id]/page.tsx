import Link from "next/link";
import { notFound } from "next/navigation";
import { comparableHistory, daysSinceLatest, fmt, fmtDate, high30, latestValid, loadItems, type Obs } from "../../../lib/data";
import { iconFor } from "../../../lib/icons";
import { describeSource } from "../../../lib/sources";
import { HOUSEHOLD, perMonth, usageLabel } from "../../../lib/usage";

export const dynamic = "force-dynamic";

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
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Price from ${fmt(lo)} to ${fmt(hi)}`}>
        {levels.map((v) => (
          <g key={v}>
            <line x1={PL} x2={W - PR} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeWidth="2" />
            <text x={PL - 8} y={y(v) + 6} textAnchor="end" fontSize="17" fontWeight="800" fill="var(--muted)">{fmt(v)}</text>
          </g>
        ))}
        <text x={PL} y={H - 6} fontSize="16" fill="var(--muted)">{fmtDate(hist[0].observedAt)}</text>
        <text x={W - PR} y={H - 6} fontSize="16" fill="var(--muted)" textAnchor="end">{fmtDate(hist[hist.length - 1].observedAt)}</text>
        <polygon points={area} fill="var(--tint)" />
        <polyline points={line} fill="none" stroke="#7c5cff" strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round" />
        {hist.map((h, i) => (
          <circle key={i} cx={x(t[i])} cy={y(h.price)} r="5" fill="#7c5cff" stroke="var(--card)" strokeWidth="2" />
        ))}
      </svg>
      {all.length > hist.length && <figcaption>Some prices didn’t look right, so they’re left off the chart. Details below.</figcaption>}
    </figure>
  );
}

export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const item = (await loadItems()).find((i) => i.id === Number(id));
  if (!item) notFound();
  const latest = latestValid(item);
  const high = high30(item);
  const hist = [...comparableHistory(item)].sort((a, b) => a.observedAt.localeCompare(b.observedAt));
  const usage = usageLabel(item.id, item.unit);
  const source = describeSource(item.latest?.retailer, item.latest?.sourceUrl);
  const pct = latest && high && latest.price < high ? ((high - latest.price) / high) * 100 : null;
  const lowest = hist.filter((h) => !h.excludeFromDrops).reduce<number | null>((m, h) => (m === null || h.price < m ? h.price : m), null);

  return (
    <>
      <Link href="/" className="back">← Back to all prices</Link>

      <div className="hero-item">
        <div className="hero-head">
          <span className="ico" aria-hidden>{iconFor(item.name)}</span>
          <div>
            <h1>{item.name}</h1>
            {item.switchable === "fixed" && <span className="badge" style={{ marginLeft: 0 }}>Fixed — can’t shop around</span>}
          </div>
        </div>
        {latest ? (
          <>
            <div className="hero-price">
              <span className="now price">{fmt(latest.price)}</span>
              <span className="per">{item.latest?.retailer ? `at ${item.latest.retailer}` : ""}</span>
            </div>
            {usage && perMonth(item.id) > 0 && perMonth(item.id) !== 1 && (
              <p className="item-usage" style={{ margin: "6px 0 0", fontSize: 15 }}>
                {usage[0].toUpperCase() + usage.slice(1)} — about {fmt(latest.price * perMonth(item.id))} a month for {HOUSEHOLD}
              </p>
            )}
            {item.switchable !== "fixed" && source?.official && pct !== null && pct >= 1 && <span className="save-chip">↓ {pct.toFixed(0)}% — save {fmt(high! - latest.price)}</span>}
            {source?.official && (
              <div><a className="cta" href={source.url} target="_blank" rel="noopener noreferrer">See it at {item.latest?.retailer ?? "the shop"}</a></div>
            )}
            {source && !source.official && (
              <p className="source-note">
                We found this price on <a href={source.url} target="_blank" rel="nofollow noopener noreferrer">{source.host}</a>,
                not on {item.latest?.retailer ?? "the shop"}’s own website. Check with the shop before you buy.
              </p>
            )}
          </>
        ) : (
          <p className="muted" style={{ margin: "16px 0 0" }}>We haven’t found a price we trust yet. We check every morning.</p>
        )}
      </div>

      {latest && (
        <dl className="facts">
          <div className="fact"><dt>Highest this month</dt><dd className="price">{high !== null ? fmt(high) : "—"}</dd></div>
          <div className="fact"><dt>Lowest seen</dt><dd className="price">{lowest !== null ? fmt(lowest) : "—"}</dd></div>
          <div className="fact">
            <dt>Last checked</dt>
            <dd>{fmtDate(hist[hist.length - 1].observedAt)}</dd>
            {(daysSinceLatest(item) ?? 0) >= 3 && <span className="badge warn" style={{ marginLeft: 0 }}>Not confirmed for {daysSinceLatest(item)} days</span>}
          </div>
        </dl>
      )}

      <Chart hist={hist} />

      {hist.length > 0 && (
        <section style={{ marginTop: 32 }}>
          <h2 className="subhead">Price history</h2>
          <ul className="list hist">
            {[...hist].reverse().map((h, i) => (
              <li className="item" key={`${h.observedAt}-${i}`}>
                <span className="item-text">
                  <span className="item-name">{fmtDate(h.observedAt)}</span>
                  {h.excludeFromDrops && <span className="item-meta" style={{ display: "block" }}>{h.excludeReason}</span>}
                </span>
                <span className={`item-price price${h.excludeFromDrops ? " bad" : ""}`}>{fmt(h.price)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
