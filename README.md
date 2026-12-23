# cheaper.fyi — Singapore price tracker

Tracks Singapore retail prices across **Monthly shopping / Occasional purchases / Optional spending**.
Live site: `cheaper.fyi` (custom domain pending — see below) · Vercel project: `cheaper-fyi`

## What the site shows

- Item list grouped Core / Durables / Optional, with latest price, retailer and source link
- Product search and per-item price history with a retailer photo when the scanner has one
- Basket totals **per group** — the Core total is the headline. Groups are never summed together
  (the old tracker showed one $8,946 total mixing a $3,799 aircon and $1,980/year car insurance
  with weekly groceries — meaningless)
- Major drops: Switchable items only, 15%+ below their 30-day high. Fixed items never count
- Email subscription: follow an exact product from its item page, choose categories
  such as Shoes or Pet supplies, or combine both. Leaving both choices empty follows
  all categories. Signup stores preferences in Postgres. Existing subscribers confirm
  preference changes by email. The daily scan sends one email per subscriber on days
  with a fresh major drop matching an item or category they follow.


## Published catalogue

After each scan, `/api/revalidate` writes the whole catalogue to one compressed
file in object storage (`lib/catalogue.ts`). Builds, product pages, the homepage,
sitemap and search read that file. Each publish reads only the observations added
since the last one, then merges them.

PostgreSQL is still used by the scan, alerts, subscriber accounts and older photos
that have not moved to Blob. It is also the fallback for builds and pages until
the first catalogue is published. A build with neither source fails, so the
previous deployment stays live.

After editing existing prices or photos in the database, rebuild the whole file:
`curl -X POST -H "Authorization: Bearer $REVALIDATE_SECRET" "$SITE_URL/api/revalidate?full=1"`

Storage is chosen in `lib/object-store.ts`: `CATALOGUE_DIR` uses a directory on
disk, otherwise Vercel Blob is used when configured. To move hosts, add another
`ObjectStore` there. With several servers, also give Next.js a shared cache handler
so clearing the cache reaches all of them.

## Search performance

Search, suggestions and basket pages share a read-only catalogue in each warm
server process, built from the published catalogue. Concurrent requests wait for
the same build. Before the first publish it reads one row per listing from
PostgreSQL; without a database it uses the bundled snapshot.

The index maps one-, two- and three-character sequences to products. Each
query starts with the shortest matching list, checks every full term, then
ranks name matches ahead of category and unit matches. The 256 most recently
used result pages are cached in memory. No external search service is required.

Every process rebuilds its index on the first search after a new catalogue is
published.
Suggestion responses can also stay in the CDN cache for five minutes. When
checking capacity, measure the first request separately from warm traffic,
and include unique queries, short prefixes and full search pages.

## Popularity ranking

`lib/popularity.ts` scores each item from 0 to 1. It decides the order of baskets, search
results, deals and the sitemap, and which pages are prebuilt and warmed.

- 75% is the FairPrice review count, on a log scale. It stands in for sales.
- 25% is the best position on a FairPrice category page, which the shop sorts by popularity.
- Hand-picked items (IDs below 100) score at least 0.6, and drinks the bubble tea shops call
  bestsellers at least 0.5. Anything else without FairPrice data scores 0 and lists last.

Deals are ordered by discount × (0.3 + popularity). Every item can still be found by search.
Run `npm run popularity` about once a month to refresh `data/popularity.json`, then commit it.

## Bubble tea

Medium-cup prices from the shops' own websites:

- **Each-a-Cup**: read daily from each product page (`eachACupSize` in `data/sources.json`).
- **KOI Thé and PlayMade**: published only as a picture. The prices were read by hand, and
  the scan confirms that the shop still links the same picture (`data/picture-menus.json`).
  When it changes, those drinks fail with `layout_changed`. Read the new menu, update the
  prices in `data/sources.json`, then update the picture's URL and `sha256`.

Chagee and iTEA don't publish prices on their websites.

## The false-drop rule (built into the data)

A drop only counts for the **same model at the same retailer, at a current price**.
Expired promos and purchase-with-purchase (PWP) prices do not count.
If a shop's price keeps jumping back up after every fall (two or more rises of
15%+ in 30 days), there is no trustworthy "was" price, so none of its dips is
shown as a drop. That removes feed noise like FairPrice's alternating
promo/shelf prices while leaving genuine one-way price cuts in place.
Observations that break this are flagged `excludeFromDrops` in `data/seed.json` and are
excluded from both the 30-day high and the latest price used for drop math:

- Washing machine $1,199 (8–9 Dec) — that was the **dryer** on the same Mega Discount Store page.
  Real baseline $649 → $559 is −13.9%, save $90 — a near drop, not a $640 major drop.
- Coffee beans $24 (8 Dec) — one-day spike at A-Price; usual price $14. Back to $14 is not a drop.
- Cooking oil $7.50 (10 Dec) — PWP price, 8–14 Dec promo. Not a straight shelf-price drop.
- Thai fragrant rice $11.80 (10 Dec) — source is a 2025 CNY catalogue PDF, not a current price.

Cleaned major drops as of 10 Dec 2026: SIM-only $12 → $6/mo (−50%, save $6), chicken breast
$8.90 → $7.29 (−18.1%, save $1.61).

## Data

- Source: Muse artifact `singapore-price-tracker`, exported 10 Dec 2026 via `getdashboard` +
  `listobservations`. **50 items, 107 observations, 30 priced.**
- `data/seed.json` includes the original export and the verified prices for newly tracked
  products. The bundled storefront photos live in `public/catalog`. Routine scans
  link verified photos from Postgres.
- Public listings, item pages and price alerts require a verified product photo and a usable price.
- The home deals grid also shows verified single-item FairPrice discounts checked in the last 24 hours. Those cards label the shop’s published regular price. Featured drops and alerts use tracked price history.
- Other shops: `npm run harvest:shops` adds Sheng Siong products (official sitemap +
  JSON-LD) and current Lazada catalogue discounts as seller claims (shown under shop
  discounts, never as real drops). The `shops.yml` workflow refreshes Lazada after
  the FairPrice scan. Sheng Siong blocks GitHub's egress IPs, so its import runs
  with `--ingest=https://www.cheaper.fyi/api/harvest/ingest` (requires
  `SCAN_REVIEW_TOKEN`) from a network the shop answers. Shopee's public pages and
  API block server-side requests, so it needs an official affiliate API key first.
- `db/schema.sql` is the Postgres schema + seed (same data, `psql "$DATABASE_URL" -f db/schema.sql`).

## Stack

Next.js 15 (App Router) on Vercel, Postgres on Neon (free tier), GitHub for code.
`DATABASE_URL` unset → the site reads the bundled seed snapshot, so it works before the DB exists.
The homepage and item pages are cached until the data changes: after saving prices the scan
calls `POST /api/revalidate` (Bearer `REVALIDATE_SECRET`, set in both GitHub repository secrets
and Vercel Production), and a daily rebuild is the safety net. If that call fails the scan job
fails. Item pages render on demand so new products can appear after a scan without a deployment.

## Setup still needed

1. **GitHub repo** — the Muse GitHub App cannot create repos (403 on `create_repository`).
   Create an empty repo `cheaper-fyi` under HainanZhao on github.com, select it in the
   Muse GitHub App installation, then push this directory. After that, link it in Vercel
   (`create_git_project`) for deploys on push.
2. **Neon Postgres** — the Neon integration is already installed on the Vercel team (Free plan,
   region `sin1` Singapore). There is no API/MCP call to provision a database: in the Vercel
   dashboard go Storage → Marketplace → Neon → Create database, connect it to this project,
   then `POST /api/seed` once with header `x-seed-secret: <SEED_SECRET>` to load the data.
3. **Domain cheaper.fyi** — public DNS returned NXDOMAIN on 10 Dec 2026: the domain does not
   appear registered yet. Do **not** assume Porkbun. Once it is registered, point it at Vercel:
   in Vercel project → Settings → Domains → add `cheaper.fyi`, then add the DNS records
   Vercel shows (A `76.76.21.21` or the CNAME Vercel assigns) at the registrar. Until then
   the site lives at `cheaper-fyi.vercel.app`.
4. **Daily price scan — built, needs the database + 2 secrets.** Runs from GitHub Actions
   (`.github/workflows/scan.yml`, 01:00 SGT / 17:00 UTC). A second 04:00 SGT tick retries a
   dropped or late run and skips itself when the day already has recorded prices
   (`npm run scanned-today`). It checks official product
   pages for product name/size, SGD, stock and promo conditions, and holds >40% overnight
   moves until confirmed. Configured FairPrice sources with a search term can fall back
   to a matching stand-in.

   After tracking existing items, the scan searches FairPrice for the categories in
   `data/discovery.json`. It adds up to three new items per run after verifying stock, an
   SGD price and a downloadable product photo on the retailer's site. It deduplicates by
   the SKU in the offer URL or by its product path, records the first price, and pins
   the product page for subsequent scans.
   Discovered products appear in the catalog and keep their own price history and alerts.
   Every run is stored (`scan_runs`, `scan_results`, `source_health`); pages failing 7 days in a
   row are retried weekly. Reader tests (`npm test`, saved shop pages in `tests/fixtures`) run
   before each scan. Setup:
   - Connect the database and run `POST /api/seed` once (creates base tables).
   - GitHub repo → Settings → Secrets → Actions: `DATABASE_URL`. For the daily digest, also set `SENDER_API_KEY` and `SENDER_FROM_EMAIL`. Set the Actions variable `NEXT_PUBLIC_SITE_URL` to the canonical `https://www.cheaper.fyi` so digest emails link to the real site.
   - Vercel env: `NEXT_PUBLIC_SITE_URL=https://www.cheaper.fyi` (links in confirmation, welcome and digest emails; the fallback is the same origin); `SCAN_REVIEW_TOKEN` (random string) for the review agent; `CRON_SECRET`
     only if you want to trigger `/api/refresh` manually.
   - Local test: `npm run scan -- --dry` (no database needed). Repeat `--item=ID` to select products, for example `npm run scan -- --dry --item=75 --item=83`.
   - Preview discovery on its own with `npm run scan -- --dry --discover`. Dry runs compare candidates against the bundled catalog. Live runs also check existing database records.
   - Verified product photos are stored in Postgres once per content hash. Scans reuse images whose source URL is unchanged. If an image fails, the price still records.
   **Configurable readers and sources (no deploy needed).** A shop page can be described as a
   JSON recipe and stored in the database; sources can then point at it (`"reader": "courts"` or
   `"courts@3"` to pin a version). A recipe names where the fields live — JSON-LD, an embedded
   `<script id>` payload, a JSON endpoint, or the HTML (CSS selector + optional regex) — and never
   executes code. Endpoints use `Authorization: Bearer $READER_TOKEN` (falls back to `CRON_SECRET`):
   - Test a recipe on a live page (nothing stored):
     `POST /api/readers` with `{ "recipe": {...}, "testUrl": "https://shop.example/product/1" }`
   - Store it once the preview looks right: same body plus `"enable": true`.
   - `GET /api/readers` lists versions; `POST /api/readers` with `{ "key", "version", "enabled" }`
     enables or disables a version (rollback).
   - Add a source (existing item, or a new one): `POST /api/sources` with
     `{ "itemId": 34, "retailer": "Courts", "url": "https://...", "match": ["..."], "reader": "courts" }`
     — or give `"item": { "name", "category", "unit", "group": "core" }` to create the item too.
     The source is read once against the live page; it is only stored if the read passes
     (`"force": true` overrides). `GET /api/sources` lists database sources.
   Recipe shape: `{ key, hosts[], format: html|json|json-ld|embedded-json, scriptId?, root?,
   fields: { name, price, regularPrice?, currency?, available?, imageUrl?, promo? }, availableText? }`;
   each field is `{ json: "path[#Type].to.value" }`, `{ css: "selector", attr?, regex? }` or
   `{ text: "constant" }`. JSON paths support array indexes (`[0]`), type filters (`[#Product]`)
   and mapping over arrays. When prices only exist behind an API, add
   `request: { method, url, headers, body }` — objects in `body` are sent as JSON, and the
   response is parsed with the same `fields` (use `"format": "json"`). For flows that need a
   token first, use `request.chain`: an ordered list of `{ url, method, headers, body, save }`
   steps where `save: { token: "result.token" }` stores a JSON value and later URLs/bodies use
   `${token}`; `request.vars` seeds values such as a store or outlet code. The last step's
   response is parsed by `fields`.
   **Daily review agent:** `GET /api/scan/issues` with `Authorization: Bearer $SCAN_REVIEW_TOKEN`
   returns open problems (failing / stand-in / paused sources, items with no source), each with
   a `kind` and a fix `hint`, plus `scanOverdue`. Fixes are edits to `data/sources.json` (or the
   readers in `lib/pricing` for `layout_changed`) pushed to main. If a shop blocks
   automated requests, the scanner records the failure and keeps the last verified price.
5. **Email sending (Sender.net) — optional.** In Sender.net create an API token
   (Settings → API access tokens) and use a sender address you've verified there.
   Set `SENDER_API_KEY` (the token) and `SENDER_FROM_EMAIL` (the sender address) in both
   Vercel (Production; signup and preference emails) and GitHub repository secrets
   (the daily price-drop digest), then redeploy Vercel. Emails go through Sender.net's
   transactional API (`POST https://api.sender.net/v2/message/send`). Never put the key
   in chat, code, or git.

   The digest runs once after both scan shards succeed. GitHub Actions also
   accepts the legacy `SENDGRID_FROM_EMAIL` secret as a fallback for the sender
   address. To validate the configuration, database schema and qualifying drops
   without sending email, run `gh workflow run scan.yml -f check_alerts_only=true`.
   This check does not verify provider acceptance or inbox delivery.

   Email signups are double opt-in: the address gets one "Confirm your email" message (at
   most one per hour) and receives alerts only after the owner taps confirm. Every alert has an
   Unsubscribe button using a random per-subscriber token (never the address) plus
   `List-Unsubscribe` / one-click headers; unsubscribing happens only on a button press (POST),
   so email link scanners can't trigger it. Preview every template at `/emails` in `npm run dev`.
6. **Google sign-in — "My alerts" page (`/account`).** Signed-in users manage alerts without
   confirmation emails (Google has verified the address). Setup:
   - Google Cloud Console → APIs & Services → OAuth consent screen: External, app name
     cheaper.fyi, scopes `openid`, `email`, `profile` only.
   - Credentials → Create OAuth client ID → Web application. Authorized JavaScript origin
     `https://cheaper-fyi.vercel.app`; authorized redirect URI
     `https://cheaper-fyi.vercel.app/api/auth/callback/google` (add `http://localhost:3000`
     and `http://localhost:3000/api/auth/callback/google` for local testing).
   - Vercel env (Production): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `NEXTAUTH_SECRET`
     (`openssl rand -base64 32`) `NEXTAUTH_URL=https://cheaper-fyi.vercel.app` and `NEXT_PUBLIC_GOOGLE_SIGNIN=1`
     (sign-in buttons stay hidden until this is set), then redeploy.
   Sessions are signed cookies (JWT); no session table. Without these variables `/account`
   says sign-in isn't available and email signup still works.

## Retailer coverage

The target list is EcommerceGuide’s December 2026 Singapore ranking. Its score combines
organic traffic with other signals. The scan uses pinned products and records the
advertised item price in SGD. Shipping, order minimums and other checkout costs can vary.
[Singapore ranking and methodology](https://ecommerceguide.com/top/singapore/)

| Rank | Website | Scan status |
| ---: | --- | --- |
| 1 | Lazada Singapore | Sampled product pages provided SKU and stock markup but omitted the unconditional price. |
| 2 | Shopee Singapore | Sampled public listing did not expose a verifiable price and variant. |
| 3 | Amazon Singapore | Enabled for a pinned ASIN and seller with a matching in-stock SGD buy box. |
| 4 | Amazon.com | Sampled product did not expose a purchasable SGD buy box for Singapore. |
| 5 | FairPrice | Enabled, including pet supplies and stationery. |
| 6 | IKEA Singapore | Enabled for exact furniture SKUs. |
| 7 | Carousell Singapore | Sampled price belonged to a one-off listing. A repeatable new-retail offer remains unverified. |
| 8 | Samsung Singapore | Enabled for an exact accessory SKU. |
| 9 | Nike Singapore | Enabled for a pinned shoe style and size with delivery stock verified through Nike’s public inventory API. |
| 10 | Etsy | Sampled listing returned HTTP 403. |
| 11 | UNIQLO Singapore | Sampled product requests timed out. |
| 12 | adidas Singapore | Sampled product returned HTTP 403. |
| 13 | Watsons Singapore | Sampled product returned HTTP 403. |
| 14 | SHEIN Singapore | Sampled product redirected to a CAPTCHA. |
| 15 | eBay | Sampled listing returned HTTP 403. |
| 16 | AliExpress | A stable SGD offer for a pinned variant remains unverified. |
| 17 | Decathlon Singapore | Enabled for a pinned fitness product. Public delivery availability is checked at Singapore postal code 397799. |
| 18 | Temu Singapore | Enabled for a pinned product with an explicit in-stock SGD offer. |
| 19 | JD.com | Sampled product did not expose a Singapore SGD offer. |
| 20 | ZALORA Singapore | Sampled product returned HTTP 403. |

## Vercel metrics

The app includes Vercel Web Analytics for page views and Speed Insights for real-user
performance on Vercel deployments. Enable both in the project and deploy the updated
app. [Web Analytics setup](https://vercel.com/docs/analytics/quickstart) ·
[Speed Insights setup](https://vercel.com/docs/speed-insights/quickstart)

## Run locally

```bash
npm install
npm run dev   # http://localhost:3000
npm run build # verify production build
```
