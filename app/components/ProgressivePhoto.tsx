"use client";

import { useEffect, useRef, useState } from "react";
import { HD_PHOTO_SIZES, PHOTO_SIZES, PREVIEW_SIZES } from "../../lib/photo-sizes";

type Props = {
  src: string; width: number; height: number; className?: string;
  /** "list": blurred thumbnail, then the list photo. "detail": the (usually cached) list photo, then a sharper copy. */
  kind?: "list" | "detail";
  sizes?: string;
  priority?: boolean;
};

const PREVIEW_WIDTHS = [64, 128];
const HD_WIDTHS = [256, 640, 1280];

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

function srcSetFor(source: string, widths: number[]): string {
  return widths.map((w) => `${proxyUrl(source, w)} ${w}w`).join(", ");
}

/**
 * Photos are served through /api/photo, which resizes to WebP per width and
 * caches at the edge. The browser picks a variant from srcSet using `sizes`, so
 * phones fetch ~15-30 KB previews instead of the full original. Vercel's own
 * image optimizer is bypassed (its quota stopped serving these: HTTP 402).
 */
export function ProgressivePhoto({ src, width, height, className = "", kind = "list", sizes, priority = false }: Props) {
  const [sharp, setSharp] = useState(false);
  const hdRef = useRef<HTMLImageElement>(null);
  const detail = kind === "detail";
  const source = sourceOf(src);

  // An image can finish loading before React hydrates; onLoad never fires then and
  // the card stays blurred. Check `complete` after mount and reveal on error too.
  useEffect(() => {
    const img = hdRef.current;
    if (img?.complete && img.naturalWidth > 0) setSharp(true);
  }, [source]);

  if (!source) {
    return (
      <span className="photo-stack">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className={`${className} photo-hd is-sharp`} src={src} alt="" width={width} height={height} loading={priority ? "eager" : "lazy"} decoding="async" />
      </span>
    );
  }

  const loading = priority ? "eager" : "lazy";
  const previewSizes = detail ? PHOTO_SIZES : PREVIEW_SIZES;
  const hdSizes = sizes ?? (detail ? HD_PHOTO_SIZES : PHOTO_SIZES);

  return (
    <span className="photo-stack">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className={`${className}${detail ? "" : " photo-preview"}`}
        src={proxyUrl(source, 96)}
        srcSet={srcSetFor(source, PREVIEW_WIDTHS)}
        sizes={previewSizes}
        alt="" width={width} height={height}
        loading={loading} decoding="async"
        fetchPriority={priority ? "high" : "auto"}
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={hdRef}
        className={`${className} photo-hd${sharp ? " is-sharp" : ""}`}
        src={proxyUrl(source, 640)}
        srcSet={srcSetFor(source, HD_WIDTHS)}
        sizes={hdSizes}
        alt="" width={width} height={height}
        onLoad={() => setSharp(true)}
        onError={() => setSharp(true)}
        loading={loading} decoding="async"
        fetchPriority={priority ? "high" : "auto"}
      />
    </span>
  );
}
