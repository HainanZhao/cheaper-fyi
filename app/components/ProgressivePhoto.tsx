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

export function ProgressivePhoto({ src, width, height, className = "", kind = "list", sizes, priority = false }: Props) {
  const [sharp, setSharp] = useState(false);
  const detail = kind === "detail";
  return (
    <span className="photo-stack">
      <Image
        className={`${className}${detail ? "" : " photo-preview"}`}
        src={src} alt="" width={width} height={height} priority={priority}
        sizes={detail ? PHOTO_SIZES : PREVIEW_SIZES}
      />
      <Image
        className={`${className} photo-hd${sharp ? " is-sharp" : ""}`}
        src={src} alt="" width={width} height={height} priority={priority}
        sizes={sizes ?? (detail ? HD_PHOTO_SIZES : PHOTO_SIZES)}
        onLoad={() => setSharp(true)}
      />
    </span>
  );
}
