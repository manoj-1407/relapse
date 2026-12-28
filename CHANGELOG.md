# Changelog

All notable changes to Relapse are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- **Sidebar scrolling in the operator console.** The left navigation panel no
  longer clips content when the viewport is short. The nav groups now sit inside
  a `flex-1 overflow-y-auto` region, while the brand header, runtime status
  widget, and user footer card are pinned outside the scroll area with
  `flex-shrink-0`. The fix works at all supported viewport heights, with mouse
  wheel, trackpad, keyboard, and touch.

### Added

- **Requirements traceability report.** A complete audit of every WORK_ORDER
  requirement against the current code, with implementation file references, test
  coverage, production vs offline status, and an honest verdict on what works,
  what needs live credentials, and what a human must do.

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
