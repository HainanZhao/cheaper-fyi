"use client";

import { useEffect, useState } from "react";

type Lang = "en" | "zh";
const KEY = "cheaper_lang";

// A lightweight translation layer for the main storefront copy. Product names,
// shop names and long legal text stay as published by the retailer.
const ZH: Record<string, string> = {
  "Price drops": "降价",
  "Price reversals": "价格波动",
  "Baskets": "生活成本",
  "Get alerts": "获取提醒",
  "Check the price before you buy": "买之前先比价",
  "Find a product": "搜索商品",
  "Search": "搜索",
  "Rice": "大米",
  "Milk": "牛奶",
  "Eggs": "鸡蛋",
  "Bubble tea": "奶茶",
  "Coffee": "咖啡",
  "Chicken": "鸡肉",
  "Diapers": "尿布",
  "Tissue": "纸巾",
  "Shampoo": "洗发水",
  "Shop discounts": "商店折扣",
  "These are the shop’s own claims, including Lazada strike-through prices. We haven’t confirmed the higher price ourselves.": "商家自己标示的折扣（包括 Lazada 划线价），我们未核实原价。",
  "Cheaper at Sheng Siong": "昇菘更便宜",
  "Fish, seafood and meat that cost less than FairPrice — plus fresh picks FairPrice doesn’t carry.": "比 FairPrice 更便宜的鱼、海鲜和肉类，以及 FairPrice 没卖的新鲜精选。",
  "Sheng Siong · fresh pick": "昇菘 · 新鲜精选",
  "Sheng Siong · cheaper than FairPrice": "昇菘 · 比 FairPrice 便宜",
  "Not tracked at FairPrice": "FairPrice 未追踪",
  "Flyers": "促销传单",
  "This week’s Giant, Prime and 7-Eleven flyer pages.": "本周 Giant、Prime 与 7-Eleven 的促销页。",
  "Newly tracked products": "新追踪商品",
  "What things cost": "生活开销",
  "Rough monthly costs for a family of four in Singapore, based on how often we’d expect you to buy each item. Big purchases are spread over how long they last. Only products we track are counted.": "新加坡四口之家的每月大概开销，按我们估计的购买频率计算；大件商品按使用年限分摊。",
  "Get price-drop alerts": "获取降价提醒",
};

const ATTRS = ["placeholder", "aria-label", "title"] as const;

function translate(root: HTMLElement, lang: Lang) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  for (const node of nodes) {
    const text = node.nodeValue ?? "";
    const trimmed = text.trim();
    if (!trimmed) continue;
    const key = (node as Text & { __i18nKey?: string }).__i18nKey ?? trimmed;
    if (!(key in ZH)) continue;
    (node as Text & { __i18nKey?: string }).__i18nKey = key;
    const next = lang === "zh" ? ZH[key] : key;
    const lead = text.match(/^\s*/)?.[0] ?? "";
    const tail = text.match(/\s*$/)?.[0] ?? "";
    const value = `${lead}${next}${tail}`;
    if (node.nodeValue !== value) node.nodeValue = value;
  }
  for (const el of Array.from(root.querySelectorAll("*"))) {
    for (const attr of ATTRS) {
      const current = el.getAttribute(attr);
      if (!current) continue;
      const key = el.getAttribute(`data-i18n-${attr}`) ?? current;
      if (!(key in ZH)) continue;
      el.setAttribute(`data-i18n-${attr}`, key);
      el.setAttribute(attr, lang === "zh" ? ZH[key] : key);
    }
  }
}

export default function LanguageSwitch() {
  const [lang, setLang] = useState<Lang>("en");

  useEffect(() => {
    const stored = (localStorage.getItem(KEY) === "zh" ? "zh" : "en") as Lang;
    setLang(stored);
    const apply = () => translate(document.body, stored);
    apply();
    document.documentElement.lang = stored === "zh" ? "zh-Hans" : "en-SG";
    const observer = new MutationObserver(() => translate(document.body, stored));
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  const change = (next: Lang) => {
    setLang(next);
    localStorage.setItem(KEY, next);
    document.documentElement.lang = next === "zh" ? "zh-Hans" : "en-SG";
    translate(document.body, next);
    window.dispatchEvent(new Event("cheaper-lang"));
  };

  return (
    <label className="lang-switch">
      <span className="sr-only">Language</span>
      <select value={lang} onChange={(e) => change(e.target.value as Lang)} aria-label="Language">
        <option value="en">English</option>
        <option value="zh">中文</option>
      </select>
    </label>
  );
}
