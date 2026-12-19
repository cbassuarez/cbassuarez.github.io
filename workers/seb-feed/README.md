# seb-feed Worker

Shared Cloudflare Worker for site and lab APIs.

## Local dev

From the repo root:

```bash
WRANGLER_LOG_PATH=.wrangler/logs npx --yes wrangler dev --config workers/seb-feed/wrangler.toml
```

## Checks

```bash
npm run test:seb-feed
npm run dry-run:seb-feed
```

## Public surfaces

- `GET /api/feed`
- `GET /api/status` — `{ "status": null }` or `{ "status": { "text": "…", "at": "ISO timestamp" } }`
- `POST /api/status` — owner SSH relay only; `{ "text": "…" }` replaces the line, `{ "clear": true }` removes it
- `GET /api/hit` — counts a visit; `{ "value": all-time page views, "since": "YYYY-MM-DD", "at": "…" }`
- `POST /api/blog/views?page=/blog/continue/` increments that article's shared count. `GET` only reads it. Each page has its own SQLite-backed object with a single integer. The browser sends the canonical path once per load, including refreshes. A return from the back/forward cache only reads. For a new article add the canonical path in `src/blog-views.ts`, the breadcrumb and `/blog/page.js` in the page, and the two index entries in `public/blog/index.html` and `public/sitemap.xml`.
- `GET|POST /api/guestbook`
- `POST /api/contact`
- `POST /api/string/pluck`
- `GET /api/string/recent`
- `GET /api/corpus/*`
- `GET|POST /api/this-person/*`
- `GET /api/presence`
- `GET /api/health`

## Owner status line

The status uses one `HITS_KV` key (`site:status`) with no expiry or history.
Public reads are uncached HTTP responses; Cloudflare KV propagation can still
take about a minute. Writes require the existing verified `RELAY_SECRET`
signature, the `ssh` surface, and a credential allowlisted by
`MESSAGES_ADMIN_CREDENTIALS`. A Gemini certificate, a browser token, an unsigned
header or another SSH key cannot write. The existing `RATE_LIMIT_MESSAGES_POST`
binding limits owner updates. `MESSAGES_SECRET` is not needed for this public
line because no visitor identity is stored.

Post through `ssh ssh.cbassuarez.com status set "your line"` after deploying both
this Worker and `cli-server/`. Reuse the inbox's allowlisted owner key. No new
storage binding or secret is required when those services are already set up.

## Page views

`/api/hit` reads Cloudflare's daily page views for the zone (`CF_ZONE_ID`,
`CF_API_TOKEN`, optional `CF_ANALYTICS_SINCE`). Cloudflare keeps about a year
of daily totals, so each finished UTC day (two days back) is folded into one
`HITS_KV` record, `hits:all-time-v1`, and stays counted after Cloudflare drops
it. `since` is the first day in that record; nothing earlier can be recovered.
The record is written at most once a day.

Cloudflare's totals trail real traffic by a few minutes, so each visit also
moves the count up by at least one from the last number shown, kept in
`hits:shown-v1`. When Cloudflare's total passes that number it is shown again,
so a visit is not counted twice for long. Past the `RATE_LIMIT_HIT` limit a
visit gets the last number shown with `"counted": false` and adds nothing.
