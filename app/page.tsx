import Link from "next/link";
import { type Catch, caughtThisWeek, daysSinceLatest, monthlyCost, fmt, fmtDate, fmtPct, loadItems, hasOfficialSource, groupTotals, high30, latestValid, majorDrops, type Group, type Item } from "../lib/data";
import { hasDb } from "../lib/db";
import { iconFor } from "../lib/icons";
import { HOUSEHOLD, perMonth, usageLabel } from "../lib/usage";
import SubscribeForm from "./components/SubscribeForm";

export const dynamic = "force-dynamic";

// Shopper-facing names; GROUP_META keeps the internal/data labels.
const BASKETS: Record<Group, { label: string; emoji: string; desc: string }> = {
  core: { label: "Monthly shopping", emoji: "🛒", desc: "Groceries, household items, bills and transport — the things you buy every month." },
  durables: { label: "Big-ticket buys", emoji: "📦", desc: "Appliances, phones and other things you buy once in a while." },
  optional: { label: "Car, baby & childcare", emoji: "🧸", desc: "Only matters if your family has a car, a baby or a child in preschool." },
};
const GROUPS = Object.keys(BASKETS) as Group[];

// Savings are only claimed for prices read from the retailer's own site.
const dropPct = (item: Item) => {
  if (item.switchable === "fixed" || !hasOfficialSource(item)) return null;
  const valid = latestValid(item);
  const high = high30(item);
  return valid && high && valid.price < high ? ((high - valid.price) / high) * 100 : null;
};

// Prices not re-confirmed for this long are marked so nobody shops on an old price.
const STALE_DAYS = 3;

function ItemRow({ item }: { item: Item }) {
  const last = item.history[item.history.length - 1];
  const pct = dropPct(item);
  const monthly = monthlyCost(item);
  const usage = usageLabel(item.id, item.unit);
  return (
    <li>
      <Link href={`/item/${item.id}`} className="item">
        <span className="ico" aria-hidden>{iconFor(item.name)}</span>
        <span className="item-text">
          <span className="item-name">{item.name}</span>
          {item.switchable === "fixed" && <span className="badge" title="You can’t shop around for this one">Fixed</span>}
          {last?.excludeFromDrops && <span className="badge warn" title={last.excludeReason}>Double-check</span>}
          {(daysSinceLatest(item) ?? 0) >= STALE_DAYS && (
            <span className="badge warn" title="We couldn’t confirm this price recently">{daysSinceLatest(item)} days old</span>
          )}
          <span className="item-meta" style={{ display: "block" }}>{item.latest?.retailer}</span>
          {monthly !== null && usage && perMonth(item.id) > 0 && perMonth(item.id) !== 1 && (
            <span className="item-usage">{usage} · {fmt(monthly)} a month</span>
          )}
        </span>
        <span className="item-price price">
          {item.latest && fmt(item.latest.price)}
          {pct !== null && pct >= 1 && <span className="down">↓ {pct.toFixed(0)}%</span>}
        </span>
      </Link>
    </li>
  );
}

function CatchRow({ c }: { c: Catch }) {
  return (
    <li>
      <Link href={`/item/${c.item.id}`} className="item" title={c.why}>
        <span className="ico" aria-hidden>{iconFor(c.item.name)}</span>
        <span className="item-text">
          <span className="item-name">{c.item.name}</span>
          <span className="item-meta" style={{ display: "block" }}>
            <span className="catch-kind">{c.title}</span> · <span className={c.realIsSaving ? "good" : undefined}>{c.real}</span>
          </span>
        </span>
        <span className="item-price fake price" aria-label={`Looked like ${fmtPct(c.looked.from, c.looked.to)}`}>
          {fmtPct(c.looked.from, c.looked.to)}
        </span>
      </Link>
    </li>
  );
}

export default async function Home() {
  const items = await loadItems();
  const totals = groupTotals(items);
  const drops = majorDrops(items);
  const caught = caughtThisWeek(items);
  const latestDate = items.flatMap((i) => i.history.map((h) => h.observedAt)).sort().pop();

  // Real price moves that fall short of the 15% deal bar.
  const near = items
    .map((i) => ({ item: i, pct: dropPct(i) }))
    .filter((x): x is { item: Item; pct: number } => x.pct !== null && x.pct >= 1 && x.pct < 15)
    .sort((a, b) => b.pct - a.pct);

  return (
    <>
      <section className="hero">
        <h1>Shops say it’s on sale. We check.</h1>
        <p className="hero-lede">
          Same product, same shop, every morning — compared with the past 30 days, so fake sales don’t fool you.{latestDate && <> Updated {fmtDate(latestDate)}.</>}
        </p>
      </section>

      {caught.length > 0 && (
        <section className="tight">
          <h2 className="subhead">Fake deals we caught this week</h2>
          <ul className="list">
            {caught.slice(0, 3).map((c) => <CatchRow c={c} key={c.item.id} />)}
          </ul>
          {caught.length > 3 && (
            <details className="pending">
              <summary>{caught.length - 3} more</summary>
              <ul className="list">
                {caught.slice(3).map((c) => <CatchRow c={c} key={c.item.id} />)}
              </ul>
            </details>
          )}
        </section>
      )}

      <section className="tight">
        <h2 className="subhead">Real price drops</h2>
        {drops.length > 0 && (
          <div className="deals">
            {drops.map((d) => (
              <Link href={`/item/${d.item.id}`} className="deal" key={d.item.id}>
                <span className="sticker"><b>{d.pct.toFixed(0)}%</b><small>OFF</small></span>
                <div className="deal-top">
                  <span className="ico" aria-hidden>{iconFor(d.item.name)}</span>
                  <div>
                    <div className="deal-name">{d.item.name}</div>
                    <div className="deal-where">at {d.item.latest?.retailer}</div>
                  </div>
                </div>
                <div className="deal-prices">
                  <span className="now price">{fmt(d.latest)}</span>
                  <span className="was">{fmt(d.high)}</span>
                </div>
                <span className="save-chip">You save {fmt(d.saving)}</span>
              </Link>
            ))}
          </div>
        )}

        {drops.length === 0 && (
          <p className="empty">
            Nothing is 15%+ cheaper today{near.length > 0 ? " — these smaller drops are real:" : "."}
          </p>
        )}

        {near.length > 0 && (
          <>
            {drops.length > 0 && <h3 className="subhead">Smaller drops, but real</h3>}
            <ul className="list">
              {near.map(({ item }) => <ItemRow item={item} key={item.id} />)}
            </ul>
          </>
        )}
      </section>

      <SubscribeForm />

      <section>
        <h2>What things cost</h2>
        <p className="lede">
          What it costs a month for {HOUSEHOLD}, based on how often you buy each thing. Big items
          are spread over the years they last, so a new washer doesn’t swamp the grocery bill.
        </p>
        <div className="baskets">
          {GROUPS.map((g) => (
            <a href={`#${g}`} className={`basket${g === "core" ? " main" : ""}`} key={g}>
              <span className="emoji" aria-hidden>{BASKETS[g].emoji}</span>
              <span className="label">{BASKETS[g].label}</span>
              <span className="total price">{fmt(totals[g].total)}<small> /month</small></span>
              <span className="count">{totals[g].priced} of {totals[g].count} items priced</span>
            </a>
          ))}
        </div>
        {!hasDb() && <p className="note">Showing prices from 10 Dec 2026 while daily updates are being switched on.</p>}
      </section>

      {GROUPS.map((g) => {
        const group = items.filter((i) => i.group === g);
        const priced = group.filter((i) => i.latest);
        const pending = group.filter((i) => !i.latest);
        return (
          <section key={g} id={g}>
            <div className="group-head">
              <h2>{BASKETS[g].emoji} {BASKETS[g].label}</h2>
              <span className="price">{fmt(totals[g].total)}<small> /month</small></span>
            </div>
            <p className="group-desc">{BASKETS[g].desc}</p>
            <ul className="list">
              {priced.map((i) => <ItemRow item={i} key={i.id} />)}
            </ul>
            {pending.length > 0 && (
              <details className="pending">
                <summary>Still finding prices for {pending.length} items</summary>
                <div className="chips">
                  {pending.map((i) => (
                    <Link href={`/item/${i.id}`} className="chip" key={i.id}>
                      <span aria-hidden>{iconFor(i.name)}</span>{i.name}
                    </Link>
                  ))}
                </div>
              </details>
            )}
          </section>
        );
      })}
    </>
  );
}
