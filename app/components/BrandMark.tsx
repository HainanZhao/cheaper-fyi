const CHEAPER_TAG = "M21.41 11.58l-9-9C12.05 2.22 11.55 2 11 2H4c-1.1 0-2 .9-2 2v7c0 .55.22 1.05.59 1.42l9 9c.36.36.86.58 1.41.58s1.05-.22 1.41-.59l7-7c.37-.36.59-.86.59-1.41s-.23-1.06-.59-1.42zM5.5 7C4.67 7 4 6.33 4 5.5S4.67 4 5.5 4 7 4.67 7 5.5 6.33 7 5.5 7z";
// The same punched price tag, shaped like a falling drop.
const PRICEDROP_TAG = "M12 .8C12 .8 4 9.6 4 15a8 8 0 0 0 16 0C20 9.6 12 .8 12 .8ZM12 7.3a1.9 1.9 0 1 1 0 3.8 1.9 1.9 0 0 1 0-3.8Z";

function Logo({ name, path }: { name: string; path: string }) {
  return (
    <span className={`brand-logo brand-${name}`}>
      <span className="brand-mark" aria-hidden>
        <svg viewBox="0 0 24 24" focusable="false" role="presentation"><path fill="currentColor" fillRule="evenodd" d={path} /></svg>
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
      <Logo name="cheaper" path={CHEAPER_TAG} />
      <Logo name="pricedrop" path={PRICEDROP_TAG} />
    </>
  );
}
