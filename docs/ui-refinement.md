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

## Verified gaps

- LCP was not captured (the test browser was headless without LCP observers
  registered before paint). Use Chrome DevTools or Lighthouse for LCP/CLS.
- No before/after CLS measurement was taken. The route fallback and mobile
  header fixes remove known layout jumps, but this is not yet quantified.
- Fallback in-flight dedupe reduces duplicate GETs within one tab only; there is
  no cross-tab cache.
