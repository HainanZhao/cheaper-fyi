#!/usr/bin/env python3
"""Harvest the public FairPrice product feed into bulk-import candidates.

The feed (173 MB, refreshed hourly) is the retailer's own catalogue export:
product_name, retail/offer price, brand, categories, stock and the product URL.
That makes breadth cheap and accurate compared with crawling pages.

Usage:
  python3 scripts/harvest-feed.py --out /tmp/feed.jsonl --limit 12000
  python3 scripts/harvest-feed.py --existing /tmp/existing_urls.txt
"""
import argparse
import csv
import io
import json
import re
import sys
import urllib.request

FEED = "https://storage.googleapis.com/dev-martech-asia-southeast1-product-feed/db_product_catalog/combined/sfmc_product_feed.csv"
UA = "Mozilla/5.0 (compatible; cheaper.fyi price checker; +https://cheaper.fyi)"

SIZE = re.compile(r"(\d+(?:\.\d+)?)\s*(kg|g|ml|l|cl)\b", re.I)
MULTI = re.compile(r"(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*(kg|g|ml|l|cl)\b", re.I)
STOP = {"fresh", "pure", "original", "new", "value", "pack", "family", "premium", "fairprice", "singapore", "quality", "frozen", "chilled", "bundle"}


def size_of(name: str):
    m = MULTI.search(name)
    if m:
        return f"{m.group(1)} x {m.group(2)}{m.group(3).lower()}"
    m = SIZE.search(name)
    return f"{m.group(1)}{m.group(2).lower()}" if m else None


def match_words(name: str, size):
    tokens = [w for w in re.split(r"\s+", re.sub(r"[^a-z0-9.\s-]", " ", name.lower())) if len(w) >= 3 and w not in STOP and not w.isdigit()]
    out = []
    if tokens:
        out.append(tokens[0])
        noun = next((w for w in tokens[1:] if len(w) >= 4 and not SIZE.fullmatch(w)), None)
        if noun:
            out.append(noun)
    if size:
        out.append(size.replace(" ", "").lower())
    # de-duplicate, keep order
    return list(dict.fromkeys(out))


def map_category(primary: str, parent: str, grand: str):
    text = f"{primary} {parent} {grand}".lower()
    if any(k in text for k in ("electronic", "appliance", "tv", "audio", "computer", "laptop", "mobile", "phone", "camera", "gaming", "headphone", "speaker")):
        return "Electronics", "durables"
    if any(k in text for k in ("household", "cleaning", "laundry", "kitchen", "bedding", "bath", "storage", "home")):
        return "Household Durables & Services", "core"
    if any(k in text for k in ("baby", "kids", "toys", "child")):
        return "Miscellaneous Goods & Services", "optional"
    if "pet" in text:
        return "Pet supplies", "optional"
    if any(k in text for k in ("health", "pharmacy", "personal care", "beauty", "oral", "vitamin")):
        return "Health", "core"
    if any(k in text for k in ("beer", "wine", "liquor")):
        return "Beer", "optional"
    if any(k in text for k in ("snack", "sweet", "chocolate", "biscuit", "ice cream", "indulgence", "confection")):
        return "Food", "optional"
    return "Food", "core"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="/tmp/feed.jsonl")
    ap.add_argument("--limit", type=int, default=12000)
    ap.add_argument("--existing", help="file of URLs already tracked, one per line")
    args = ap.parse_args()

    existing = set()
    if args.existing:
        with open(args.existing) as fh:
            existing = {line.strip() for line in fh if line.strip()}

    req = urllib.request.Request(FEED, headers={"User-Agent": UA})
    lines = []
    seen = set()
    rows = 0

    with urllib.request.urlopen(req, timeout=180) as resp:
        text = io.TextIOWrapper(resp, encoding="utf-8", errors="replace")
        reader = csv.DictReader(text)
        for row in reader:
            rows += 1
            try:
                stock = float(row.get("stock") or 0)
            except ValueError:
                continue
            if stock <= 0:
                continue
            price = row.get("offer_price") or row.get("retail_price") or ""
            try:
                price_value = float(price)
            except ValueError:
                continue
            if price_value <= 0:
                continue
            url = (row.get("web_link") or "").strip()
            if not url.startswith("https://www.fairprice.com.sg/product/"):
                continue
            if url in existing:
                continue
            name = re.sub(r"^\[[^\]]+\]\s*", "", (row.get("product_name") or "").strip())
            name = re.sub(r"\s+", " ", name)
            if len(name) < 4:
                continue
            slug = url.rsplit("/", 1)[-1]
            if slug in seen:
                continue
            size = size_of(name)
            words = match_words(name, size)
            if not words:
                continue
            category, group = map_category(row.get("primary_category") or "", row.get("parent_category_name") or "", row.get("grand_parent_category_name") or "")
            seen.add(slug)
            lines.append(json.dumps({
                "item": {"name": name, "category": category, "unit": size or "each", "group": group},
                "retailer": "FairPrice",
                "url": url,
                "match": words,
                "note": f"FairPrice product feed, brand {(row.get('brand') or '').strip()[:40]}",
            }, ensure_ascii=False))
            if len(lines) >= args.limit:
                break

    with open(args.out, "w") as fh:
        fh.write("\n".join(lines) + ("\n" if lines else ""))
    print(f"scanned {rows} feed rows, wrote {len(lines)} candidates to {args.out}", file=sys.stderr)
    print(len(lines))


if __name__ == "__main__":
    main()
