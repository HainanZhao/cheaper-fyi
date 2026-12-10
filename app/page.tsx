import Link from "next/link";
import { GROUP_META, fmt, fmtDate, getItems, groupTotals, high30, latestValid, majorDrops, type Group } from "../lib/data";
import { hasDb } from "../lib/db";
import SubscribeForm from "./components/SubscribeForm";

export const dynamic = "force-dynamic";

export default function Home() {
  const items = getItems();
  const totals = groupTotals(items);
  const drops = majorDrops(items);
  const priced = items.filter((i) => i.latest).length;
  const latestDate = items
    .flatMap((i) => i.history.map((h) => h.observedAt))
    .sort()
    .pop();

  // Near drops: down vs 30-day high but below the 15% major-drop bar.
  const near = items
    .filter((i) => i.switchable === "switchable")
    .map((i) => {
      const latest = latestValid(i);
      const high = high30(i);
      if (!latest || high === null || latest.price >= high * 0.85 || latest.price >= high) return null;
      return { item: i, high, latest: latest.price, pct: ((high - latest.price) / high) * 100 };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.pct - a.pct);

  return (
    <>
      <h1>cheaper.fyi</h1>
      <p className="sub">
        Singapore price tracker — 50 everyday items, checked daily. {priced} of {items.length} priced
        {latestDate ? ` · latest observation ${fmtDate(latestDate)}` : ""} · Data: {hasDb() ? "Postgres (Neon)" : "seed snapshot 10 Dec 2026 — Postgres not connected yet"}
      </p>

      <div className="cards">
        {(Object.keys(GROUP_META) as Group[]).map((g) => (
          <div className="card" key={g}>
            <h3>{GROUP_META[g].label}</h3>
            <div className="big">{fmt(totals[g].total)}</div>
            <div className="muted">
              {totals[g].priced} of {totals[g].count} items priced
              {g === "core" ? " — headline basket" : ""}
            </div>
            <p className="muted">{GROUP_META[g].description}</p>
          </div>
        ))}
      </div>

      <div className="warn">
        Baskets are <strong>never summed together</strong>. The old tracker showed a single $8,946
        total mixing a $3,799 aircon and $1,980/year car insurance with weekly groceries — that
        number is meaningless. The Core basket ({fmt(totals.core.total)}) is the headline.
      </div>

      <SubscribeForm />

      <h2>Major drops</h2>
      <p className="sub">Switchable items only, 15%+ below their 30-day high. Fixed items never count as savings.</p>
      {drops.length === 0 ? (
        <p>No major drops today.</p>
      ) : (
        <div className="cards">
          {drops.map((d) => (
            <div className="card drop" key={d.item.id}>
              <h3>
                <Link href={`/item/${d.item.id}`}>{d.item.name}</Link>
              </h3>
              <div className="big">
                {fmt(d.high)} → {fmt(d.latest)}
              </div>
              <div className="muted">
                −{d.pct.toFixed(1)}% · save {fmt(d.saving)} · {d.item.latest?.retailer} ·{" "}
                {d.item.latest?.observedAt ? fmtDate(d.item.latest.observedAt) : ""}
              </div>
              {d.item.latest?.sourceUrl && (
                <a href={d.item.latest.sourceUrl} target="_blank" rel="noreferrer">
                  Source
                </a>
              )}
            </div>
          ))}
        </div>
      )}

      {near.length > 0 && (
        <>
          <h2>Down, but below the 15% bar</h2>
          <p className="sub">
            Shown for honesty — these are real moves, just not major drops. The washing machine is
            here, not in Major drops: $649 → $559 is −13.9%, save $90. The tracker&rsquo;s $1,199 →
            $559 / $640 saving was wrong — $1,199 was the dryer on the same page.
          </p>
          <table>
            <thead>
              <tr><th>Item</th><th>30-day high</th><th>Now</th><th>Change</th></tr>
            </thead>
            <tbody>
              {near.map((n) => (
                <tr key={n.item.id}>
                  <td><Link href={`/item/${n.item.id}`}>{n.item.name}</Link></td>
                  <td>{fmt(n.high)}</td>
                  <td>{fmt(n.latest)}</td>
                  <td>−{n.pct.toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {(Object.keys(GROUP_META) as Group[]).map((g) => (
        <section key={g}>
          <h2>
            {GROUP_META[g].label} — {fmt(totals[g].total)} ({totals[g].priced}/{totals[g].count} priced)
          </h2>
          <table>
            <thead>
              <tr><th>Item</th><th>Unit</th><th>Latest price</th><th>Retailer</th><th>Observed</th><th></th></tr>
            </thead>
            <tbody>
              {items
                .filter((i) => i.group === g)
                .map((i) => (
                  <tr key={i.id}>
                    <td>
                      <Link href={`/item/${i.id}`}>{i.name}</Link>{" "}
                      {i.switchable === "fixed" && <span className="tag fixed">Fixed</span>}
                    </td>
                    <td>{i.unit}</td>
                    <td>{i.latest ? fmt(i.latest.price) : "—"}</td>
                    <td>{i.latest?.retailer ?? "—"}</td>
                    <td>{i.latest ? fmtDate(i.latest.observedAt) : "—"}</td>
                    <td>{i.latest?.sourceUrl ? <a href={i.latest.sourceUrl} target="_blank" rel="noreferrer">Source</a> : ""}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </section>
      ))}
    </>
  );
}
