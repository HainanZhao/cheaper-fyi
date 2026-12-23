"use client";

import { useEffect } from "react";

/**
 * On phones the headline fills the first screen. After 10 seconds it fades
 * away slowly and the page glides down to the top price drop, unless the
 * visitor has already started scrolling or tapping.
 */
export default function MobileDealReveal({ targetId = "deals", delayMs = 10_000 }) {
  useEffect(() => {
    if (!window.matchMedia("(max-width: 700px)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const intro = document.querySelector<HTMLElement>(".intro");
    let timer = 0;
    let glide = 0;
    const cancel = () => {
      window.clearTimeout(timer);
      window.clearTimeout(glide);
      timer = 0;
      glide = 0;
    };
    timer = window.setTimeout(() => {
      if (window.scrollY > 80) return;
      const go = () => document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth", block: "start" });
      if (!intro) { go(); return; }
      const height = intro.getBoundingClientRect().height;
      intro.style.overflow = "hidden";
      intro.style.height = `${height}px`;
      intro.style.transition = "height 2.4s ease, opacity 2.4s ease, padding 2.4s ease";
      requestAnimationFrame(() => {
        intro.style.height = "0px";
        intro.style.opacity = "0";
        intro.style.paddingTop = "0px";
        intro.style.paddingBottom = "0px";
      });
      // Start moving down only after the hero has mostly faded, so nothing jumps.
      glide = window.setTimeout(go, 1500);
    }, delayMs);
    window.addEventListener("wheel", cancel, { once: true, passive: true });
    window.addEventListener("touchstart", cancel, { once: true, passive: true });
    return () => {
      cancel();
      window.removeEventListener("wheel", cancel);
      window.removeEventListener("touchstart", cancel);
    };
  }, [targetId, delayMs]);
  return null;
}
