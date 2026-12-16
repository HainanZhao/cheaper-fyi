import { fmt, fmtDate } from "../../lib/format";

type Facts = { high: number | null; lowest: number | null };

function amount(value?: number | null) {
  if (value === undefined) return "…";
  return value === null ? "—" : fmt(value);
}

export default function ItemFacts({ values, observedAt, age = 0 }: {
  values?: Facts; observedAt?: string | null; age?: number;
}) {
  return (
    <dl className="facts" aria-hidden={!values || undefined}>
      <div className="fact"><dt>Adjusted 30-day high</dt><dd className="price">{amount(values?.high)}</dd></div>
      <div className="fact"><dt>Lowest in shown history</dt><dd className="price">{amount(values?.lowest)}</dd></div>
      <div className="fact">
        <dt>Last trusted check</dt>
        <dd>{observedAt ? <time dateTime={observedAt}>{fmtDate(observedAt)}</time> : "…"}</dd>
        {age >= 3 && <span className="badge warn">Not confirmed for {age} days</span>}
      </div>
    </dl>
  );
}
