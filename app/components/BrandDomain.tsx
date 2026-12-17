"use client";

import { useEffect } from "react";

/** Titles are cached with the page under the main name; match them to the domain, including after navigation. */
export function BrandTitle() {
  useEffect(() => {
    if (document.documentElement.dataset.brand !== "pricedrop") return;
    const rename = () => {
      if (document.title.includes("cheaper.fyi")) document.title = document.title.replace("cheaper.fyi", "pricedrop.fyi");
    };
    rename();
    const observer = new MutationObserver(rename);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, []);
  return null;
}
