function Logo({ name }: { name: string }) {
  return (
    <span className={`brand-logo brand-${name}`}>
      <span className="brand-mark" aria-hidden>
        <img src="/basket-icon.webp" alt="" width="380" height="256" />
      </span>
      <span>{name}<span className="brand-domain">.fyi</span></span>
    </span>
  );
}

/** Runs before first paint, so the wrong logo never flashes. */
export const BRAND_SCRIPT = `if(/(^|\\.)pricedrop\\./.test(location.hostname))document.documentElement.dataset.brand="pricedrop"`;

/** Both domains share the same cached HTML, so it carries both logos and CSS shows one. */
export function Brand() {
  return (
    <>
      <Logo name="cheaper" />
      <Logo name="pricedrop" />
    </>
  );
}
