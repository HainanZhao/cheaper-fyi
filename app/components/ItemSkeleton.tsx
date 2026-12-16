import Link from "next/link";

export default function ItemSkeleton({ name, image }: { name?: string; image?: string }) {
  return (
    <div className="item-page item-loading">
      <Link href="/" className="back" prefetch={false}>← Back to all prices</Link>
      <div className="hero-item hero-item-photo">
        <div className="product-photo-frame skeleton">
          {image && <img className="product-photo" src={image} alt="" width={360} height={330} />}
        </div>
        <div className="hero-head">
          <p className="product-category section-label" role="status">Loading price history…</p>
          {name ? <h1>{name}</h1> : <div className="skeleton skeleton-title" />}
          <div aria-hidden="true">
            <div className="skeleton skeleton-price" />
            <div className="skeleton skeleton-line" />
            <div className="skeleton skeleton-action" />
          </div>
        </div>
      </div>
      <div className="facts" aria-hidden="true">
        {[1, 2, 3].map(key => <div key={key} className="fact skeleton skeleton-fact" />)}
      </div>
      <div className="history" aria-hidden="true">
        <h2>Price history</h2>
        <div className="skeleton skeleton-chart" />
      </div>
    </div>
  );
}
