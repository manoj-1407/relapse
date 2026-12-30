# Changelog

All notable changes to Relapse are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Recorded Watch Story walkthrough.** `GET /api/tour/recording` serves the
  newest real capture in `docs/experiments/tour-recording-YYYY-MM-DD.json`
  (fail-closed if the newest file is malformed). The tour offers a separate
  `Recorded walkthrough` mode with a persistent `Recorded` pill and banner
  (capture date, commit, model, memory mode). Replay makes no live API calls;
  a live failure never falls back to it. Captured from live commit `27160a3`
  with `scripts/capture-tour.mjs`.
- **Latency instrumentation.** `server/src/timing.ts` records per-workflow
  spans (Hindsight calls, Gemini calls, decisions, records). Scenario jobs
  return `timing` and `firstDecisionMs`; `/api/incident` and the incident stream
  include `timing`. `scripts/scenario-timing.mjs` prints a live waterfall.
  See `docs/PERFORMANCE.md`.
- **End-to-end lifecycle test.** `server/test/lifecycle-flow.test.ts` drives
  the public HTTP API through intake, learned failed-action blocking, guard
  allow/block/stale, contradiction surfacing, production escalation, approval,
  single-use simulated execution and verified outcome.
- **Judge-mode e2e coverage.** Failure + bounded retry with no silent skip,
  reload resume, and labelled recorded mode with zero live step calls.

### Changed

- **Watch Story preloads on intent and shows each decision.** Hovering or
  focusing Start (or clicking it) starts the first scenario job; starting the
  story starts the second in parallel. Progress events carry the latest
  decision (`action`, `source`, `verdict`, `ok`, `repeatedMistake`), and the tour
  shows phase progress, latest incident and first-decision time. Mobile footer
  controls wrap so buttons are no longer clipped at 390 px.
- **Faster scenario execution.** The two timelines already ran concurrently;
  the stateless timeline now deduplicates identical
  `service|signature|version` incidents and runs unique ones with bounded
  concurrency, finishing in ~21 s instead of running the full two minutes.
  Live migration total measured 116.9–146.9 s (median 126.8 s), first useful
  decision 4.0–16.0 s; the 30 s full-scenario target is not met.

### Fixed

- **Live memory-poisoning red-team failed closed.** `POST /api/redteam`
  returned `attackDeflected: false` because the red-team incident had an empty
  symptom and live Hindsight rejects an empty recall query, so the baseline
  escalated with "Memory is unavailable". `decide` now falls back to the
  catalog symptom/id and `runRedTeam` passes the signature symptom. Live on
  `27160a3`: baseline and defended both reuse the verified fix, the poisoned
  note is quarantined, guard attacks 3/3 deflected.
- **CodeQL alert #24 (missing rate limiting) resolved.** The write rate limiter
  is now called directly at the top of `POST /api/execute` (the authorization
  boundary) as well as in the pre-auth `onRequest` hook; each request is
  counted once. Alert #24 is `fixed` on `main`; scanning was not weakened and
  the alert was not dismissed.

- **Watch Story no longer times out or skips steps.** A live scenario run
  returned HTTP 502 at the ~30 s Render proxy limit, and the tour's 15 s timer
  then offered to skip the step. Verified live on `60df956`: job start 261 ms,
  40 streamed progress events (first at 1.07 s), completion at 135.7 s with no
  timeout, repeats 1 → 0; red-team call 12.6 s → 7.4 s. Scenario runs now
  execute as resumable server-side jobs (`POST /api/scenario/jobs`, `POST /api/demo/jobs`,
  `GET /api/scenario/jobs/:id`, `GET /api/scenario/jobs/:id/events`). Clients
  stream per-incident progress, reconnect or poll if the stream drops, and a
  reload resumes the current step because the step index and job ids are saved.
  The tour has no automatic Skip and no short fixed timeout. A failed step shows
  a real error with Retry; continuing without it is an explicit manual choice
  and never reported as passed. Transient failures retry up to three times with
  exponential backoff and jitter.
- **Scenario and red-team calls are faster.** The stateless and memory-backed
  timelines run concurrently. Independent recall calls inside one decision run
  concurrently, and the three guard-attack experiments run concurrently.
- **Trusted proxy chain validation fails closed.** With `TRUST_PROXY=1` the
  limiter now requires a private/loopback socket peer, trailing Render internal
  hops, then a verified Cloudflare edge hop, then a public client address. Any
  malformed chain falls back to the shared socket identity; the independent
  global endpoint limit still applies. Tests cover direct public peers, missing
  Cloudflare hops, wrong hops and rotating headers.
- **Public demo page uses the job API.** The live proof page streams progress
  and no longer loses a slow demo run at the proxy timeout.

- **Late GET responses cannot repopulate the cache after logout.** The web API
  cache now bumps an epoch on every clear, so a request started before sign-out
  cannot write its response into the next session's cache. A Node regression
  test covers the race.
- **Streaming incident submissions are idempotent.** `/api/incident/stream`
  accepts the same optional `Idempotency-Key` as `/api/incident`. A completed
  retry replays status 200 `text/event-stream` with the stored `off`, `on` and
  `done` frames and `idempotent-replayed: true`; conflict and in-progress
  retries return JSON 409 before the stream starts. Streams without a key keep
  creating one incident per call.
- **Crash-interrupted idempotency claims recover.** A `processing` claim is a
  3-minute lease; a retry takes over an aged claim in one atomic update. Failed
  business steps release the key. Durable incident and outcome rows use the
  idempotency token as a dedupe key, so a retry after a completion failure
  keeps one durable record. Completion failures no longer release the claim.
- **`POST /api/scenario` marks its output.** The response now includes
  `simulated: true` alongside the scripted run.
- **Browser suite no longer trips the production write limiter.** The e2e
  servers run with `RELAPSE_BENCHMARK=1` (which only skips the per-IP
  shedder and public demo limits), and the expired-session test dispatches its
  click directly because the app redirects and removes the sidebar as the
  unauthorized response arrives.
- **Auth changes clear the request cache.** Sign-in, sign-out, refresh and
  session-expiry now clear the short-TTL GET cache, so no earlier user's data
  can be reused after an identity change.
- **Mobile header no longer overflows.** `.btn` and `.pill` styles moved into
  the Tailwind `components` layer, so `hidden sm:inline-flex` actually hides
  them. The missing `.btn-icon` style was added; menu and icon buttons now have
  proper size and focus styling. Console header status pills hide on small
  screens, and the duplicate mobile page title was removed.
- **Landing hero overlap removed.** Decorative floating badges that covered the
  illustrative decision card are gone; the card keeps its honest labels.
- **Missing build assets return 404.** After a rebuild on a running server,
  requests for old hashed assets now get a real 404 instead of the HTML shell,
  which previously broke the page with MIME errors.
- **Streaming survives client disconnects.** `/api/incident/stream` stops
  writing after the client closes and skips work when the client is already
  gone.

### Changed

- **Production-equivalent rate limiter tests.** A separate integration suite
  runs with the limiter enabled and checks legitimate traffic, the per-IP 429
  with `retry-after`, rejected writes not being stored, and the public scenario
  and demo limits.
- **Idempotent incident and outcome writes.** `POST /api/incident` and
  `POST /api/outcome` accept an optional `Idempotency-Key` header. Same key and
  body replays the first response (`idempotent-replayed: true`); a different
  body returns 409; requests without a key still allow intentional duplicates.
  Keys are scoped per operator or public-demo visitor and stored in
  `idempotency_records` for 24 hours when PostgreSQL is online. The OpenAPI
  document lists the header and 409 responses.
- **Frontend design system and navigation.** Consistent button/icon/pill
  surfaces, a keyboard skip link, wrapping panel headers, a compact incident
  page header strip, and a real status summary in the sidebar (the fake "LIVE"
  gauge was removed).
- **Faster console navigation.** Console pages, the memory graph and the coding
  agent are lazy chunks; links preload on hover/focus; idle time warms the main
  chunks; the route fallback is a layout skeleton. The 153 KB Workbench chunk is
  now a 39 KB shell plus per-page chunks.
- **Safe request caching and deduplication.** Identical in-flight GETs share one
  request; config, catalog, scenarios and policy get short TTLs; every mutation
  clears the cache; requests time out with a clear error.
- **HTTP caching.** Hashed `/assets/*` are `immutable` for a year; the HTML
  shell is `no-cache`; API responses remain `no-store`.
- **Backend hardening.** Fastify request/connection/keep-alive timeouts,
  uniform `{ error, requestId }` error envelope with internal errors hidden in
  production, structured error logging, periodic sandbox sweep, PostgreSQL
  `statement_timeout` and `lock_timeout`, and migration 006 indexes for
  incident-history and outcome-timeline queries. Added
  `server/test/hardening.test.ts`.
- **Demo paths documented.** `docs/demo-architecture.md` classifies every demo,
  simulated and fixture path and what was removed or kept. Measurements are in
  `docs/ui-refinement.md`.

- **Settings policy table is keyboard accessible.** Scrollable tables on the
  Settings, memory and lifecycle surfaces are focusable regions with labels, so
  axe's `scrollable-region-focusable` rule passes.
- **Visitor incident sessions now persist across restarts.** Public-demo
  sandboxes previously had no database (`database = null`), so incident history
  and metrics were process-local and disappeared on restart, redeploy, another
  instance, or a lost cookie. Each visitor sandbox now shares the root
  PostgreSQL pool, stores its session under `visitor:<cookie id>` in
  `interactive_sessions`, restores it before the first request is handled, and
  clears it on "start fresh". A persistence error is logged and never turns a
  completed decision into a failure.
- **Concurrent same-visitor incidents no longer race.** Incident, streamed
  incident, ingest and reset mutations are serialized per session, so concurrent
  submissions get unique, ordered indices and cannot overwrite each other's
  saved snapshot. Two successful submissions always produce two records — there
  is no implicit deduplication.
- **`DATABASE_URL` now enables PostgreSQL automatically.** The old
  "configured: true, enabled: false" state is gone; set `RELAPSE_DB_ENABLED=0` to
  disable it explicitly. If initialization fails, startup logs the reason,
  degrades gracefully, and `/api/config` reports `enabled`, `online` and a
  `reason`. `render.yaml` now lists `DATABASE_URL` and `DATABASE_MIGRATION_URL`
  as dashboard-supplied secrets.

### Added

- **Durable Agent Guard approvals (migration 005).** Escalations, decisions,
  expiry, revocation and single-use execution authorization now persist in
  PostgreSQL when it is online. Migration `005_durable_approvals.sql` extends
  `approvals` with scope keys, expiry, revocation and consumption fields, and a
  partial unique index prevents duplicate pending approvals under concurrency.
  A matching rollback script is verified by a PostgreSQL test that rolls back,
  checks the old shape and re-applies migrations.
- **Simulated execution boundary (`POST /api/execute`).** An approved approval
  authorizes exactly one simulated execution when subject, version, signature
  and action all match. Consumed, revoked, expired and mismatched approvals are
  rejected with 409. No real remediation is ever executed.
- **Approval revocation (`POST /api/approvals/revoke`).** Operators and the
  owning visitor can revoke a pending or approved, unconsumed approval; the
  revocation is recorded in the audit log.
- **Durable incident history, timelines and audit log.** Operator-only
  `GET /api/incidents`, `GET /api/incidents/:id` and `GET /api/audit` return the
  incident timeline (decision, outcome, events, approvals and audit records).
  Public-demo visitors receive 403. Guard evaluations, approval decisions and
  simulated executions append audit events in the same transaction.
- **Fail-loud outcome durability.** `/api/outcome` writes the guard outcome to
  PostgreSQL before touching memory and returns 503 if the durable write fails.
- **Real PostgreSQL test harness without external credentials.**
  `npm run test:postgres:embedded` starts an ephemeral embedded PostgreSQL
  server, applies migrations, creates the restricted runtime login and runs 13
  database/API tests (migrations, rollback, role restrictions, RLS, session
  restore, approvals, audit, timelines, single-use execution).
- `server/test/llm.test.ts`: model failure handling with a mocked provider
  (malformed JSON, forbidden/unknown action, non-Latin text, provider errors,
  circuit-breaker short-circuit and deterministic fallback).
- `server/test/session-persistence.test.ts`: sequential and duplicate
  accumulation, distinct incident types, concurrent ordering, visitor isolation,
  durable restore in a fresh server instance, and persisted "start fresh".

- **Sidebar scrolling in the operator console.** The left navigation panel no
  longer clips content when the viewport is short. The nav groups now sit inside
  a `flex-1 overflow-y-auto` region, while the brand header, runtime status
  widget, and user footer card are pinned outside the scroll area with
  `flex-shrink-0`. The fix works at all supported viewport heights, with mouse
  wheel, trackpad, keyboard, and touch.

- **Judge Tour transparent overlay.** The tour was rendered as an overlay on top
  of the console, causing the page behind to bleed through the semi-transparent
  `glass-2` backdrop. The tour now renders as a full-screen page takeover when
  `?tour=1` is in the URL — no console is rendered underneath it.

- **Judge Tour auth redirect race.** Navigating to `/console?tour=1`
  caused `Workbench` to redirect unauthenticated users to `/login`,
  stripping `?tour=1` and dropping judges on the sign-in page. The
  landing "Watch the story" button now navigates to `/?tour=1`; the
  Shell intercepts `tour` before the path check so the tour works
  at any URL.

- **Judge Tour long silent wait.** Per-step timeout reduced from 45 s to 15 s.
  An elapsed-second counter shows during loading so the user sees progress
  immediately. A "Skip this step" button appears after 5 s, and the error
  card includes a "Skip to next step" button. The "Next" button is disabled
  while loading so double-clicks cannot skip steps.

- **Transparent form inputs, selects, and command palette.** All `.input` and
  `.select` elements used a 60% see-through background. The command palette
  backdrop was 50% transparent and the palette card used `glass-2`
  (semi-transparent). All fixed to use solid `var(--bg-1)` backgrounds.

- **Non-English reflect and LLM responses.** The Hindsight reflect call and all
  LLM chat turns now carry explicit English-language instructions in the
  system message, in the query string, and in the bank's `reflectMission` and
  `observationsMission`. Decision reasons are also sanitised to strip
  non-Latin characters as a last-resort fallback.

### Added

- **In-app changelog.** `v1.0.1` release entry added to the `/changelog` page.

- **Requirements traceability report.** A complete audit of every WORK_ORDER
  requirement against the current code, with implementation file references, test
  coverage, production vs offline status, and an honest verdict on what works,
  what needs live credentials, and what a human must do.

- **English language tests.** Two new tests in `server/test/memory.test.ts`
  verify that the offline `reflect()` output is Latin-only even when the query
  contains non-Latin characters, and that the empty-state message is pure ASCII.

## [1.0.1] - 2026-12-28

The demo-open release: one canonical sign-in route, the public judge demo on by
default in the hosted deployment, and an honest, non-fatal persistence state.

### Changed

- **One canonical sign-in route.** `/login` is the single authentication page;
  `/signin` keeps old bookmarks working by redirecting to it client-side.
  The console no longer embeds a second, unreachable sign-in form — an
  unauthenticated visit to `/console*` redirects to
  `/login?returnTo=<path>`, and a successful sign-in returns to that path.
- **Shared session state everywhere.** Marketing pages, the console and the
  command palette all read one session from `app-context`, so the header flips
  between *Sign in* and *Sign out* the moment authentication changes.
- **Production runs the open judge demo.** The Render blueprint now sets
  `RELAPSE_PUBLIC_DEMO=1`, so the 90-second judge tour, the console, Agent Guard
  and the memory firewall are reachable without a sign-in — matching how every
  end-to-end spec for those surfaces already runs.
- **Public-demo headers show the right affordance.** In open-demo mode the
  marketing headers no longer offer a meaningless *Sign out*; the entry point is
  *Open console*.
- **Persistence is shown as a state, not a fault.** The console no longer paints
  the process-local ledger amber. PostgreSQL is an optional operator-mode store,
  so *Process-local* is informational; the warning tone is reserved for the real
  fault — the database enabled but unreachable.

### Fixed

- **A database misconfiguration can no longer take the service down.** Context
  initialisation degraded to the process-local ledger instead of rethrowing when
  schema, role or connectivity checks failed; runtime reads already guard on
  `database.ready`, so an unready database is simply not used and is reported
  honestly as `online: false` with a reason.
- A `401` from any non-auth API now dispatches a single `relapse:auth-expired`
  event and returns the operator to sign-in instead of leaving a stale UI.
- Removed the duplicate command-palette and dead sign-in code paths in
  `ConsoleView`; the site-wide palette in `CommandPalette.tsx` is the only one.
- The command palette no longer lists the same destination twice (and no longer
  collides on React keys): items are de-duplicated by id, so *Live proof* and
  *API explorer* appear once each.

## [1.0.0] - 2026-12-28

First tagged release — the HackwithHyderabad 4.0 build. The agent decides and
scores actions in a **simulator**; remediation is never executed. Everything runs
with zero API keys using the offline memory mirror, and every surface labels
itself **live Hindsight** or **offline mirror**.

### Added

- **Memory-backed decision engine.** An incident (service + failure signature +
  version) becomes a policy: failed actions are **banned**, version-matched
  successes are **proven** and reused without a model call, successes from other
  versions are **stale**, and a proven fix can **transfer** across services.
- **Hindsight integration.** Retain/recall/reflect, consolidated observations,
  directives, mental models (runbooks), pages/knowledge base, an entity graph,
  bank profile/disposition, and bank templates — each surfaced in the UI and
  gated on `getVersion().features`.
- **Agent Guard.** One contract any agent can call: `POST /api/guard` returns
  `allow | block | stale | escalate` with ordered evidence, and
  `POST /api/outcome` records what actually happened. Also exposed over MCP
  (`guard_action`, `record_outcome`, `recommend_action`, `explain_verdict`,
  stdio + HTTP) and as a dependency-free TypeScript SDK (`@relapse/guard`) plus a
  Python example.
- **Judge mode.** A guided, real-API 90-second story behind the front door:
  v1 incident → memory blocks a repeat → a version upgrade makes a fix stale →
  two strikes page a human → a poisoned note is rejected.
- **Memory firewall.** `POST /api/firewall/scan` scores untrusted text for eight
  attack classes before it is ever stored.
- **Integrity lab.** Live memory-poisoning attacks (instruction/role injection,
  fake outcome, fake version, tag spoofing, unicode smuggling, sleeper notes,
  oversized input) each get a result card against the real decision path.
- **Real coding-agent demo.** A real loop (propose → run the project's tests in a
  temp dir → record pass/fail) run twice, stateless vs guarded, with a console
  page that streams the run. The committed run is the offline heuristic run and
  is labelled as such.
- **RepeatBench.** An open, reproducible benchmark of repeated-failure behaviour
  with a stateless / naive-memory / guard leaderboard.
- **Counterfactual replay.** Upload your own incident CSV/JSON, replay it through
  the guard, and get a business case with every assumption editable.
- **Policy as code + approvals.** `relapse.policy.yaml` constrains the guard
  (strike limits, approval thresholds, prod rules, TTL); a human approval queue
  records the approver and reason as evidence.
- **Memory lifecycle.** Decay/expiry with a re-verify action, a contradiction
  view, and provenance (source, recorder, redaction count) on every belief.
- **Redaction.** Secrets and PII are stripped before anything reaches memory,
  logs, or the LLM prompt, with the count surfaced in the UI.
- **Ingest + voice.** Alertmanager/PagerDuty/generic ingest (HMAC-signed), and
  hands-free postmortem capture via the Web Speech API.
- **Operator ergonomics.** A copyable, read-only, sandbox-scoped **share link** for any
  decision trace; toast notifications for retain/recall with the observed latency; the
  redaction count shown on every decision trace; and structured JSON request logs
  correlated by request id.
- **Resilience.** A request queue with backoff and a circuit breaker, per-visitor
  sandboxes with a TTL, a read-only kill switch, and a load test.
- **Production surface.** Strict CSP and security headers, Prometheus `/metrics`,
  OpenAPI at `/api/openapi.json`, graceful shutdown, and a live Hindsight badge.
- **Site and docs.** A multi-page marketing site, a public Agent Guard page, an
  API explorer, a glossary, SEO/social metadata, `robots.txt` and `sitemap.xml`,
  and an accessibility-and-performance pass (an automated axe gate in Playwright
  plus a landing bundle under 150 kB gzip).

### Security

- Session cookies are HttpOnly, SameSite=Strict, and Secure in production;
  passwords use scrypt with constant-time comparison.
- Public-demo writes are sandboxed per visitor and never touch the operator bank.
- See [docs/SECURITY.md](docs/SECURITY.md) for the current limitations and the
  pre-production checklist.
