import { HD_PHOTO_SIZES, PHOTO_SIZES } from "../../lib/photo-sizes";

type Props = {
  src: string; width: number; height: number; className?: string;
  /** "list": card photo. "detail": sharper item-page photo. */
  kind?: "list" | "detail";
  sizes?: string;
  priority?: boolean;
  /** Product name for screen readers and image search; empty for purely decorative use. */
  alt?: string;
};

const CARD_WIDTHS = [48, 96, 160, 256, 384, 640, 960, 1280];

/** Underlying source for /api/photo: direct URLs/paths, or the `u` inside an existing proxy URL. */
function sourceOf(src: string): string | null {
  if (src.startsWith("/api/photo?")) {
    return new URLSearchParams(src.slice(src.indexOf("?") + 1)).get("u");
  }
  if (src.startsWith("/") || src.startsWith("https://")) return src;
  return null;
}

function proxyUrl(source: string, width: number): string {
  return `/api/photo?u=${encodeURIComponent(source)}&w=${width}`;
}

/**
 * One image per photo, served through /api/photo which resizes to WebP per
 * width and caches at the edge. The browser picks a variant from srcSet/sizes
 * using the device (phones fetch the small one). There is no blurred
 * underneath-image or opacity fade: that crossfade made the picture flash and
 * look like it shifted colour while the sharp copy arrived.
 */
export function ProgressivePhoto({ src, width, height, className = "", kind = "list", sizes, priority = false, alt = "" }: Props) {
  const source = sourceOf(src);
  const loading = priority ? "eager" : "lazy";

  if (!source) {
    return (
      <span className="photo-stack">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className={`${className} photo-hd`} src={src} alt={alt} width={width} height={height} loading={loading} decoding="async" />
      </span>
    );
  }

  const photoSizes = sizes ?? (kind === "detail" ? HD_PHOTO_SIZES : PHOTO_SIZES);

  return (
    <span className="photo-stack">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className={`${className} photo-hd`}
        src={proxyUrl(source, 640)}
        srcSet={CARD_WIDTHS.map((w) => `${proxyUrl(source, w)} ${w}w`).join(", ")}
        sizes={photoSizes}
        alt={alt} width={width} height={height}
        loading={loading} decoding="async"
        fetchPriority={priority ? "high" : "auto"}
      />
    </span>
  );
}
