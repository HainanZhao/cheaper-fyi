"use client";

import { useEffect } from "react";

/**
 * On phones the headline fills the first screen. After 10 seconds it scrolls
 * down once to the top price drop, unless the visitor has already started
 * scrolling or tapping.
 */
export default function MobileDealReveal({ targetId = "deals", delayMs = 10_000 }) {
  useEffect(() => {
    if (!window.matchMedia("(max-width: 700px)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let timer = window.setTimeout(() => {
      if (window.scrollY > 80) return;
      document.querySelector(".intro")?.classList.add("mobile-intro-hidden");
      document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, delayMs);
    const cancel = () => {
      window.clearTimeout(timer);
      timer = 0;
    };
    window.addEventListener("wheel", cancel, { once: true, passive: true });
    window.addEventListener("touchstart", cancel, { once: true, passive: true });
    return () => {
      if (timer) window.clearTimeout(timer);
      window.removeEventListener("wheel", cancel);
      window.removeEventListener("touchstart", cancel);
    };
  }, [targetId, delayMs]);
  return null;
}
