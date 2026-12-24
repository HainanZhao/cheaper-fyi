"use client";

import { useEffect, useState } from "react";

type Theme = "hero" | "princess";
const KEY = "cheaper_theme";

/** Switches between a princess-style pastel skin and the hero-style default. */
export default function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>("hero");

  useEffect(() => {
    const stored = localStorage.getItem(KEY) === "princess" ? "princess" : "hero";
    setTheme(stored);
    document.documentElement.dataset.theme = stored;
  }, []);

  const change = (next: Theme) => {
    setTheme(next);
    localStorage.setItem(KEY, next);
    document.documentElement.dataset.theme = next;
  };

  return (
    <span className="theme-switch" role="group" aria-label="Page style">
      <button type="button" aria-pressed={theme === "princess"} className={theme === "princess" ? "on" : ""} onClick={() => change("princess")}>🎀 女生</button>
      <button type="button" aria-pressed={theme === "hero"} className={theme === "hero" ? "on" : ""} onClick={() => change("hero")}>⚔️ 男生</button>
    </span>
  );
}
