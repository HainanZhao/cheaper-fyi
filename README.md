# cheaper.fyi — Singapore price tracker

Daily prices for 50 everyday Singapore items, grouped **Core monthly / Durables & occasional / Optional (car / baby / childcare)**.
Live site: `cheaper.fyi` (custom domain pending — see below) · Vercel project: `cheaper-fyi`

## What the site shows

- Item list grouped Core / Durables / Optional, with latest price, retailer and source link
- Per-item history page (`/item/[id]`) with a price chart and every observation
- Basket totals **per group** — the Core total is the headline. Groups are never summed together
  (the old tracker showed one $8,946 total mixing a $3,799 aircon and $1,980/year car insurance
  with weekly groceries — meaningless)
- Major drops: Switchable items only, 15%+ below their 30-day high. Fixed items never count
- Email subscription: homepage form (email only) for the daily major-drops email.
  `POST /api/subscribe` validates the email and stores it in Postgres table `subscribers`
  (email unique, `created_at`, `status`, `source`); `POST /api/unsubscribe` and
  `GET /api/unsubscribe?email=…` mark it unsubscribed. If `SENDGRID_API_KEY` is set, a
  welcome email is sent via SendGrid; if not, signup still succeeds and no mail is sent.
  Without `DATABASE_URL` subscribe returns 501 — there is nowhere to store the subscriber.

## The false-drop rule (built into the data)

A drop only counts for the **same model at the same retailer, at a current price**.
Expired promos and purchase-with-purchase (PWP) prices do not count.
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
- `data/seed.json` is the bundled snapshot. Retailer/source URL are recorded on the latest
  observation only; older observations in the export carried price + date only.
- `db/schema.sql` is the Postgres schema + seed (same data, `psql "$DATABASE_URL" -f db/schema.sql`).

## Stack

Next.js 15 (App Router) on Vercel, Postgres on Neon (free tier), GitHub for code.
`DATABASE_URL` unset → the site reads the bundled seed snapshot, so it works before the DB exists.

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
4. **Daily refresh — built, needs CRON_SECRET + database.** `/api/refresh` (cron 00:30 UTC /
   08:30 SGT in `vercel.json`) reads only the pinned official product pages in
   `data/sources.json` — no search results, blogs or deal aggregators. Each price must come
   from the shop's own domain, match the expected product name/size, be in SGD and in stock;
   multi-buy / spend-X promos are ignored (shelf price recorded) and overnight moves >40% are
   held until the next check confirms them. Set `CRON_SECRET` in Vercel (Vercel Cron sends it
   as a Bearer token) and connect the database. Test locally without either:
   `curl "localhost:3000/api/refresh?dry=1"` (add `&item=34` for one item).
   Coverage (10 Dec dry run): 18 of 22 pinned pages read OK. GainCity blocks automated
   requests and Sheng Siong renders prices client-side, so neither is pinned yet. Review the
   drafted product choices in `data/sources.json` before enabling.
5. **Email sending (SendGrid) — optional, free trial only.** Sign up at sendgrid.com
   (no credit card to start), verify a sender, then Settings → API Keys → Create API Key
   (Restricted Access, Mail Send = Full Access only), copy the key once — it is shown
   only once, starting `SG.`. In Vercel project → Settings → Environment Variables set
   `SENDGRID_API_KEY` (the key) and `SENDGRID_FROM_EMAIL` (the verified sender address),
   then redeploy. Note: SendGrid's free entry is **100 emails/day for 60 days, then it
   stops unless you upgrade** (Essentials ~$19.95/mo) — it is a trial, not a permanent
   free tier. A sender address at `@cheaper.fyi` needs domain authentication, which can
   only be done once cheaper.fyi is registered; until then use Single Sender Verification
   for a personal email address. Never put the key in chat, code, or git.

## Run locally

```bash
npm install
npm run dev   # http://localhost:3000
npm run build # verify production build
```
