# Frontend and latency refinement

## What changed

- **Design system.** `.btn`, `.btn-icon`, `.pill` and `.surface` live in the
  Tailwind `components` layer, so utility classes (`hidden`, `flex`, `w-full`)
  can override them. Added the missing `.btn-icon` style, a visible skip link,
  and consistent focus rings. Removed the animated gradient on primary buttons.
- **Navigation and layout.** Removed the fake "LIVE" sidebar gauge and duplicate
  mobile page title. Header pills hide below `sm`, so the mobile console no
  longer overflows. Panel headers wrap on narrow screens. The incident page
  header is a compact status strip instead of a second hero. The "New incident"
  button is hidden when already on the incident page, and Refresh is hidden on
  pages with no live data.
- **Data loading.** `web/src/lib/api.ts` now deduplicates identical in-flight
  GETs, caches only safe read endpoints for short TTLs (config 15 s, catalog and
  scenarios 5 min, policy 15 s), clears the cache on every mutation, and aborts
  requests after 25 s (30 s for mutations) with a clear timeout error. Auth and
  session data are never cached across requests.
- **Code splitting and preloading.** The console shell no longer bundles every
  page. `ConsoleView`, `GuardLab`, `IntegrityLab`, `HindsightView`,
  `CodingAgent` and `MemoryGraph` load on demand. Links preload their route chunk
  on hover or focus. Idle time after first paint warms the two main chunks. The
  route fallback is a layout skeleton instead of a centered spinner.
- **HTTP caching and robustness.** Hashed assets under `/assets/` return
  `cache-control: public, max-age=31536000, immutable`. The HTML shell returns
  `no-cache`. API responses stay `no-store`. A missing asset now returns a real
  404 instead of the HTML shell (which previously broke the page after a
  rebuild on a running server).
- **Backend and database.** See `CHANGELOG.md` for request/connection timeouts,
  uniform error envelope, sandbox sweep, streaming disconnect guard, PostgreSQL
  statement/lock timeouts, and migration 006 query indexes.

## Measurements (local, Chromium, offline server, same machine)

These are local measurements, not production numbers. Each run is a single
sample, so small differences are noise. Browser cache was cold for each page load.

| Metric | Before | After | Notes |
| --- | --- | --- | --- |
| Landing DOMContentLoaded | 295 ms | 269 ms | `load` 301 → 278 ms |
| Landing JS/CSS transfer | 514 KB JS, 83 KB CSS | 517 KB JS, 84 KB CSS | Landing bundle is essentially unchanged |
| Console shell + active page JS (production build) | 153 KB single Workbench chunk (plus 331 KB app entry) | 39 KB Workbench shell + 9–54 KB per-page chunk | d3 memory graph is now a 18 KB lazy chunk |
| Hard reload of console routes (full document) | 650–759 ms | 578–938 ms | Noisy: full reloads re-run login/session work; not a reliable before/after signal |
| In-app console navigation (after only) | not measured before | 162–341 ms per section | Sidebar click → network idle; only that page's APIs are fetched |
| Duplicate `/api/config`, `/api/catalog`, `/api/scenarios` on SPA navigation | re-fetched on every full load | 0 on SPA navigation | App context holds one copy; GET cache added |
| Hashed asset caching | `no-store` (re-downloaded every load) | `immutable`, 1 year | Confirmed from response headers |
| Missing asset after rebuild | 200 HTML (module MIME error) | 404 | Confirmed with curl |

### Local load test (50 connections, 5 s per route, offline simulation, `scripts/loadtest.mjs`)

| Route | Before p50 / p99 | After p50 / p99 | Errors |
| --- | --- | --- | --- |
| `GET /api/health` | 7 ms / 70 ms | 4 ms / 49 ms | 0 |
| `GET /api/config` | 7 ms / 72 ms | 4 ms / 43 ms | 0 |
| `POST /api/scenario` | 518 ms / 913 ms | 213 ms / 419 ms | 0 |

Both runs had 0 5xx and 0 timeouts. The machine was shared and each run is a
single sample, so treat the latency drop as directional, not a benchmark-grade
claim. One intermediate run showed a 3 s p99 spike on `POST /api/scenario`; a
clean repeat gave the numbers above.

Baseline screenshots: `/tmp/before-*.png`; after screenshots: `/tmp/after-*.png`
(not committed). The audit covered landing, overview, incident lab, guard,
memory, integrity, hindsight, coding, settings and a 390×844 mobile view.

## Core Web Vitals and route verification (later pass, production build)

Measured with headless Chromium (Playwright) against the local production build
(`npm run build`, offline simulation, same machine). Each page loaded in a fresh
browser context, then waited ~1 s for late layout. These are lab measurements,
not field data (CrUX), and not production numbers.

| Page | Viewport | TTFB | DCL | LCP | CLS |
| --- | --- | --- | --- | --- | --- |
| `/` | 1440×900 | 8 ms | 241 ms | 1000 ms | 0.0009 |
| `/` | 390×844 | 4 ms | 165 ms | 708 ms | 0.0232 |
| `/product` | 1440×900 | 3 ms | 230 ms | 1864 ms | 0 |
| `/pricing` | 1440×900 | 4 ms | 226 ms | 1788 ms | 0 |
| `/docs` | 1440×900 | 4 ms | 188 ms | 1724 ms | 0 |
| `/console/overview` | 1440×900 | 3 ms | 47 ms | 384 ms | 0 |
| `/console` (incidents) | 1440×900 | 4 ms | 51 ms | 612 ms | 0.0294 |
| `/console/guard` | 1440×900 | 4 ms | 45 ms | 384 ms | 0.0175 |
| `/console/memory` | 1440×900 | 3 ms | 42 ms | 456 ms | 0.0412 |
| `/console/settings` | 1440×900 | 4 ms | 46 ms | 496 ms | 0 |

All measured LCP values are under 2.5 s and all CLS values are under 0.1 (the
"good" thresholds). TTFB is tiny because the server is local. Marketing pages
have the highest LCP: the render-blocking Google Fonts stylesheet accounts for
most of the delay on this machine; self-hosting the fonts is the next lever if a
field sample shows the same. INP was not measured (headless Chromium does not
produce a reliable interaction sample here). Console LCP arrives before the
route's data finishes loading, so these numbers do not describe content
readiness; the per-page data latency is the separate figure in the load test.

### Route audit

All 43 routes were loaded at 1440×900 and 390×844 (86 page visits): every
marketing route in `e2e/app.spec.ts`, `/replay`, `/benchmark`, every console
page, plus an unknown path. Result: no page errors, no console errors, no
horizontal scrolling (`window.scrollTo` cannot move x), one visible `h1`, and
real content on every route; the unknown path renders the 404 page.

### Preloading and cache isolation

- On `/pricing`, the only API calls on load were `GET /api/config`,
  `/api/catalog`, `/api/scenarios` and `/api/auth/session`. After 4 s idle plus
  hover and focus on "Open console", zero API calls fired. Preloading fetched
  only `/assets/*` chunks (the Workbench and pages chunks among them).
- Only safe read endpoints are cached (`config`, `catalog`, `scenarios`,
  `policy`); auth, session, approvals, memory and all mutations bypass the
  cache. `clearApiCache()` now also runs on sign-in, sign-out, explicit refresh
  and `relapse:auth-expired` (previously only on manual refresh and mutations).
  In the browser audit, sign-out issued only `POST /api/auth/logout` and moved
  to `/login`.
- Remaining limit: cache and in-flight dedupe are per tab, not shared across
  tabs or workers.

### Idempotent writes

`POST /api/incident` and `POST /api/outcome` accept an optional
`Idempotency-Key` header (8–128 chars, `[A-Za-z0-9_.:-]`). The same key and the
same body replay the first response with `idempotent-replayed: true`; a
different body returns 409; a request still in progress returns 409 with
`retry-after: 1`; a malformed key returns 422. Requests without a key behave as
before, so intentional duplicate incidents still create new records. Keys are
scoped per approval scope (operator, or one public-demo visitor cookie) and
stored in `idempotency_records` for 24 hours when PostgreSQL is online. The
streaming `/api/incident/stream` endpoint does not take an idempotency key.
