export default function LoadingItem() {
  return (
    <div className="item-page">
      <p className="back" aria-hidden>← Back to all prices</p>
      <div className="hero-item item-loading" role="status">Loading price history…</div>
    </div>
  );
}
