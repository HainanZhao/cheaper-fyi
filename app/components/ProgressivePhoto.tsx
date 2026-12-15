"use client";

import Image from "next/image";
import { useState } from "react";
import { HD_PHOTO_SIZES, PHOTO_SIZES, PREVIEW_SIZES } from "../../lib/photo-sizes";

type Props = {
  src: string; width: number; height: number; className?: string;
  /** "list": blurred thumbnail, then the list photo. "detail": the (usually cached) list photo, then a sharper copy. */
  kind?: "list" | "detail";
  sizes?: string;
  priority?: boolean;
};

/**
 * Photos are served straight from the hash-addressed image route. Vercel's image
 * optimizer quota stopped serving them (HTTP 402), the stored file is already a
 * compact webp, and the URL is immutable, so the edge cache is the delivery
 * layer instead of /_next/image.
 */
export function ProgressivePhoto({ src, width, height, className = "", kind = "list", sizes, priority = false }: Props) {
  const [sharp, setSharp] = useState(false);
  const detail = kind === "detail";
  return (
    <span className="photo-stack">
      <Image
        className={`${className}${detail ? "" : " photo-preview"}`}
        src={src} alt="" width={width} height={height} priority={priority}
        sizes={detail ? PHOTO_SIZES : PREVIEW_SIZES}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        unoptimized
      />
      <Image
        className={`${className} photo-hd${sharp ? " is-sharp" : ""}`}
        src={src} alt="" width={width} height={height} priority={priority}
        sizes={sizes ?? (detail ? HD_PHOTO_SIZES : PHOTO_SIZES)}
        onLoad={() => setSharp(true)}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        unoptimized
      />
    </span>
  );
}
