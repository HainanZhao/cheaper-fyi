"use client";

import { useEffect, useState } from "react";

type Theme = "hero" | "princess";
type Lang = "en" | "zh";
const KEY = "cheaper_theme";

/** Switches between a princess-style pastel skin and the hero-style default. */
export default function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>("hero");
  const [lang, setLang] = useState<Lang>("en");

  useEffect(() => {
    const stored = localStorage.getItem(KEY) === "princess" ? "princess" : "hero";
    setTheme(stored);
    document.documentElement.dataset.theme = stored;
    const readLang = () => setLang(localStorage.getItem("cheaper_lang") === "zh" ? "zh" : "en");
    readLang();
    window.addEventListener("cheaper-lang", readLang);
    window.addEventListener("storage", readLang);
    return () => {
      window.removeEventListener("cheaper-lang", readLang);
      window.removeEventListener("storage", readLang);
    };
  }, []);

  const change = (next: Theme) => {
    setTheme(next);
    localStorage.setItem(KEY, next);
    document.documentElement.dataset.theme = next;
  };

  const zh = lang === "zh";
  return (
    <span className="theme-switch" role="group" aria-label={zh ? "页面风格" : "Page style"}>
      <button type="button" aria-pressed={theme === "princess"} className={theme === "princess" ? "on" : ""} onClick={() => change("princess")}>🎀 {zh ? "女生" : "Girl"}</button>
      <button type="button" aria-pressed={theme === "hero"} className={theme === "hero" ? "on" : ""} onClick={() => change("hero")}>⚔️ {zh ? "男生" : "Boy"}</button>
    </span>
  );
}
