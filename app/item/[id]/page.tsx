import Link from "next/link";
import { notFound } from "next/navigation";
import { fmt, fmtDate, getItems, high30, latestValid } from "../../../lib/data";

export const dynamic = "force-dynamic";

export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const item = getItems().find((i) => i.id === Number(id));
  if (!item) notFound();
  const latest = latestValid(item);
  const high = high30(item);
  const hist = [...item.history].sort((a, b) => a.observedAt.localeCompare(b.observedAt));
  const prices = hist.filter((h) => !h.excludeFromDrops).map((h) => h.price);
  const min = prices.length ? Math.min(...prices) : 0;
  const max = prices.length ? Math.max(...prices) : 0;
  const span = max - min || 1;
  const pts = hist
    .filter((h) => !h.excludeFromDrops)
    .map((h, i, arr) => {
      const x = arr.length === 1 ? 50 : (i / (arr.length - 1)) * 100;
      const y = 90 - ((h.price - min) / span) * 80;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <>
      <p><Link href="/">← All items</Link></p>
      <h1>{item.name}</h1>
      <p className="sub">
        {item.category} · {item.unit} · {item.group} · {item.switchable === "fixed" ? "Fixed / no-choice" : "Switchable"}
      </p>
      <div className="cards">
        <div className="card">
          <h3>Latest price</h3>
          <div className="big">{latest ? fmt(latest.price) : "—"}</div>
          <div className="muted">
            {item.latest?.retailer ?? ""} · {item.latest ? fmtDate(item.latest.observedAt) : ""}
          </div>
          {item.latest?.sourceUrl && (
            <a href={item.latest.sourceUrl} target="_blank" rel="noreferrer">Source</a>
          )}
        </div>
        <div className="card">
          <h3>30-day high</h3>
          <div className="big">{high !== null ? fmt(high) : "—"}</div>
          <div className="muted">Valid observations only — flagged prices excluded</div>
        </div>
        <div className="card">
          <h3>Observations</h3>
          <div className="big">{hist.length}</div>
          <div className="muted">since 3 Dec 2026</div>
        </div>
      </div>

      {pts && (
        <svg viewBox="0 0 100 100" width="100%" height="180" preserveAspectRatio="none" style={{ background: "#fff", border: "1px solid #e3e3e0", borderRadius: 10, marginTop: 16 }}>
          <polyline points={pts} fill="none" stroke="#0b5fff" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
        </svg>
      )}

      <h2>Price history</h2>
      {hist.length === 0 ? (
        <p>No prices recorded yet.</p>
      ) : (
        <table>
          <thead><tr><th>Date</th><th>Price</th><th>Note</th></tr></thead>
          <tbody>
            {[...hist].reverse().map((h, i) => (
              <tr key={`${h.observedAt}-${i}`}>
                <td>{fmtDate(h.observedAt)}</td>
                <td>{fmt(h.price)}</td>
                <td>{h.excludeFromDrops ? `Excluded from drop math — ${h.excludeReason}` : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
