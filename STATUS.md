# cheaper.fyi — build status, 10 Dec 2026

## Done
- **Email subscription (10 Dec 2026):** homepage form (email only) for the daily major-drops
  email. `POST /api/subscribe` validates + stores in Postgres `subscribers` table
  (email unique, created_at, status, source); `POST /api/unsubscribe` and
  `GET /api/unsubscribe?email=…` mark unsubscribed. If `SENDGRID_API_KEY` is set, a
  welcome email is sent via SendGrid; if not, signup still succeeds. Without
  `DATABASE_URL` subscribe returns 501 (nowhere to store). Build clean, routes smoke-tested
  locally. **Not yet live in Neon:** the Vercel env-var read needed to verify DATABASE_URL
  timed out on approval (10 Dec) — subscribers table is in `db/schema.sql` + `/api/seed`
  but not confirmed in Neon. SendGrid not configured yet (see README §5): free entry is
  100/day for 60 days, then it stops unless upgraded.
- Next.js 15.5.29 site built and verified locally: `npm run build` clean,
  home `/` 200, `/item/18` 200, `/api/refresh` 501 (honest not-configured).
- Data migrated from Muse artifact `singapore-price-tracker` (getdashboard +
  listobservations, 10 Dec): **50 items, 107 observations, 30 priced**.
  Groups verified: Core 36, Durables 8, Optional 6. Per-group totals (10 Dec):
  Core S$434.89 (18 priced), Durables S$5,594.90, Optional S$2,916.21.
- False-drop guards in data + code: washer $1,199 (dryer price) excluded,
  coffee $24 one-day spike excluded, cooking-oil $7.50 PWP excluded,
  rice $11.80 (2025 catalogue) flagged. Cleaned major drops: SIM-only
  $12→$6 (−50%), chicken breast $8.90→$7.29 (−18.1%). Washer $649→$559
  (−13.9%) correctly shown as a near drop, not a $640 major drop.
- Postgres schema + seed: `db/schema.sql` (50 items + 107 obs, 157 INSERTs),
  `POST /api/seed` (needs DATABASE_URL + SEED_SECRET).
- Vercel project created: `cheaper-fyi`, id `prj_cu1F8H50mjx9n3uWgGrjk6nRST5p`,
  team `HainZhao's projects` (team_0mjIQwFvJzlCQX1Aw4eaahQU). No deployments yet.
- Neon integration already installed on the team (Free plan, region sin1 available).

## Blocked — needs the user (1 minute each)
1. **GitHub repo**: Muse GitHub App `create_repository` fails 403
   ("Resource not accessible by integration") — the App token cannot create
   repos in the personal account. User: create an empty repo `cheaper-fyi`
   under HainanZhao on github.com, select it in the Muse GitHub App
   installation, then push this directory (`~/workspace/cheaper-fyi/`).
   Then link it in Vercel (`create_git_project`) — deploys on push after that.
   No repo named `cheaper*` exists under HainanZhao (verified by search).
2. **Neon Postgres**: no MCP/API call provisions a database. In Vercel dashboard:
   Storage → Marketplace → Neon → Create database (Free, region sin1),
   connect to `cheaper-fyi`, then `POST /api/seed` with `x-seed-secret`.
   Until then the site reads the bundled `data/seed.json` snapshot.
3. **Domain cheaper.fyi**: public DNS (Cloudflare DoH) returned NXDOMAIN on
   10 Dec — the domain does not appear registered yet. Do NOT assume Porkbun.
   Once registered, add it in Vercel project → Settings → Domains and add
   the DNS records Vercel shows. Until then the site lives at
   `cheaper-fyi.vercel.app`.
4. **Daily price scan — built (GitHub Actions)**: `.github/workflows/scan.yml`
   runs tests then `npm run scan`. 24 sources (22 recorded in the 10 Dec dry run,
   2 found by search). Needs GitHub secret `DATABASE_URL` and Vercel env
   `SCAN_REVIEW_TOKEN`. Failures are stored in Postgres and served to the review
   agent at `GET /api/scan/issues`. Open: aircon `variant` (new vs replacement
   installation), Centrum out of stock, 19 items with no source yet.
5. **SSO protection**: the new Vercel project has `ssoProtection: enabled,
   deploymentType: all_except_custom_domains`. Check the public .vercel.app URL
   is actually reachable without login after first deploy; if not, turn off
   Vercel Authentication / SSO protection in project Settings for this public site.
