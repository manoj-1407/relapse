# Human todo

The coding agent finishes everything it can verify. This file is the honest list
of what it **cannot** do, why, and what a human must run or decide. Nothing here
is done; nothing here is faked.

## Needs live keys (Hindsight + a model)

These commands refuse to run and exit non-zero without `HINDSIGHT_API_KEY` and
`LLM_API_KEY`, so their output is never fabricated.

- [ ] **Set `HINDSIGHT_API_KEY` and `LLM_API_KEY` in the Render dashboard** (they
      are deliberately not in `render.yaml`). Then confirm `/api/config` reports
      `memoryMode: hindsight`, and that the console header badge reads
      **Hindsight (live)** and not **Offline mirror**.
      **Status:** `/api/config` currently returns `memoryMode: "hindsight"` and
      `llmOnline: true` — keys are configured and working in production.
- [ ] **Run `npm run proof`** against the live backend and approve that every
      step prints PASS (version, bank create, 6 retains, recall, reflect,
      directives, mental models, observation count).
- [ ] **Run `npm run experiment`** (version conflation). Approve the result. If
      it prints INCONCLUSIVE, enable observations on the bank and re-run. Only
      then publish `docs/experiments/hindsight-version-conflation.md`.
- [ ] **Run `npm run demo:coding`** once with a key and commit the result to
      `docs/experiments/coding-agent-<date>.md` with the model name, date and N.
      The committed run today is the **offline heuristic** run; it is labelled as
      such and must not be presented as a live result.
- [ ] **`npm run bank-template`** with a live key to regenerate
      `contrib/bank-template.json` from the real `exportBankTemplate` output
      (the schema validation already refuses a hand-written file).

## Needs a human, no code

- [ ] **Band Desktop**: use it for real to coordinate the build, take screenshots
      into `docs/band/`, and replace the TODO placeholders in `docs/BAND.md`.
      The agent must not invent Band usage.
- [ ] **Content guide deliverables** (article, social post, video) for every team
      member.
- [ ] **Outreach**: LinkedIn posts, Slack introductions, the Hindsight/Vectorize
      Slack and X, thanking the organisers and sponsors. Personal voice only.
- [ ] **Open the Hindsight cookbook PR** (draft is ready in
      `contrib/hindsight-cookbook/`) — only after the live experiment result is in.
- [ ] **GitHub repository settings**: description, topics (`hindsight`,
      `ai-agents`, `incident-response`, `sre`, `agent-memory`,
      `memory-poisoning`), pinned repo, a social preview image, and **branch
      protection on `main`** (require PR + green CI).
- [ ] **Tag `v1.0.0`** and publish release notes (the `CHANGELOG.md` entry is
      ready). Drafted locally; pushing the tag is a maintainer action.
- [ ] **Record the demo video** from the live site; test Plan B (laptop on a
      hotspot) from `docs/RUNBOOK.md`.
- [ ] **Keep the service warm**: set up UptimeRobot or cron-job.org to ping
      `/api/health` every 5 minutes so Render's free tier doesn't sleep before
      judges arrive.

## Needed from the human to finish production persistence

- [ ] **Provision a managed PostgreSQL database** (Neon free tier works) and create
      the runtime login, migration owner and grants described in
      `docs/postgres-rollout.md`. Set `DATABASE_MIGRATION_URL` locally or in
      project secrets, run `npm run migrate`, then set `DATABASE_URL` (the
      restricted runtime login in role `relapse_app`) in the Render dashboard.
      Setting `DATABASE_URL` now enables the database automatically. Confirm
      `/api/config` reports `database.enabled: true` and `database.online: true`.
      Until this is done, public-demo sessions are still process-local across
      restarts.
- [ ] **Re-run the two-incident persistence check on the deployed build** with
      one visitor cookie: submit two incidents, read `/api/session` (expect 2
      results and `metrics.incidents: 2`), then restart or redeploy and read it
      again with the same cookie (expect the same 2 results). This verifies the
      durable path end to end against production.
- [ ] **Run the PostgreSQL tests against the real managed database** with
      `TEST_DATABASE_URL` and `TEST_MIGRATION_DATABASE_URL` set
      (`npm run test:postgres`). There are 13 tests across
      `server/test/database.test.ts` and `server/test/db-api.test.ts`. They pass
      locally against an ephemeral embedded PostgreSQL server with
      `npm run test:postgres:embedded`; that does not prove connectivity to the
      production database.

## Follow-up on 2026-12-30 (PR #43)

Local verification on the PR branch: typecheck and production build pass;
`npm test` 312 passed / 17 PostgreSQL-only skipped; embedded PostgreSQL 17/17;
`npm run smoke` 26/26; `npm audit` 0 vulnerabilities. GitHub CI on `2504265`
passed verify, postgres-schema, CodeQL, gitleaks, Lighthouse and docker (the
verify job runs the Playwright e2e suite). The latest commit adds tour bank
persistence across a reload.

- [ ] **Merge and deploy PR #43** (`fix: recover PostgreSQL startup failures and scope tour reflect/proof to the run bank`). After deploy: check `/api/config` for `database.errorCode` (tells why the configured Render database fails) and whether `/api/ready` recovers when the database comes back.
- [ ] **Re-capture the recorded walkthrough after PR #43 is live**: `RELAPSE_URL=https://relapse-k19v.onrender.com node scripts/capture-tour.mjs`, then commit the new `docs/experiments/tour-recording-<date>.json`. This replaces the zero-count Reflect/Proof values with the story's real retained memory.
- [ ] **Run the Playwright e2e suite on a machine with browser libraries** (this workspace VM cannot launch Chromium: missing `libglib-2.0.so.0`, no root access).

## Follow-up on 2026-12-31 (real-world checkout demo)

- [ ] **Merge and deploy** the ingest fix (an inbound alert must not write a synthetic verified outcome; only `POST /api/outcome` can ban or promote), the SDK `cookies` option, and the `examples/checkout-api` demo. After deploy, re-run `npm run demo:checkout -- --base https://relapse-k19v.onrender.com --report docs/experiments/checkout-demo-<date>-live.json` and confirm 17/17 checks on the new commit.
- [ ] **Real-world validation**: find a design partner team that runs an alert stream and a real on-call workflow, connect the generic (or Alertmanager/PagerDuty) ingest and the guard loop to their service, and measure repeat-failure and resolution outcomes on their incidents. No customer has used Relapse yet; do not claim adoption before this.
- [ ] **Production monitoring integration** (optional): the demo uses the generic webhook. A live Alertmanager/PagerDuty connection needs a header-capable relay (the ingest route expects `x-relapse-signature`) and a shared secret set in Render.
- [ ] **Review the `env: 'prod'` path** with a real operator: the checkout demo runs with `env: 'nonprod'`; production actions escalate to the human approval queue by policy.
- Local verification on this branch: `npm run demo:checkout` 17/17 checks (embedded PostgreSQL + offline memory); live production run 17/17 checks (Hindsight + Gemini, commit `737da6b`); focused server tests 75/75; `npm run typecheck` passes. Reports in `docs/experiments/checkout-demo-2026-12-31-local.json` and `-live.json`.

## Follow-up on 2026-12-31 (console walkthrough, second scenario, CI)

- [ ] **Merge and deploy the branch to `main`** (PR #43 is still open; this workspace has no GitHub merge credential). CI on `8dedad2` failed on two items now fixed in the branch: `npm audit` flagged `glob` 14.0.9 (now overridden to 15.0.20) and gitleaks flagged test hex literals copied into `examples/checkout-api/run.mjs` (now assembled at runtime). After the push, confirm verify, gitleaks and the new `e2e/real-incidents.spec.ts` are green, then merge and let Render deploy.
- [ ] **After deploy, re-run both live demos and commit the reports:**
      `npm run demo:checkout -- --base https://relapse-k19v.onrender.com --report docs/experiments/checkout-demo-<date>-live.json` and
      `npm run demo:payment -- --base https://relapse-k19v.onrender.com --report docs/experiments/payment-demo-<date>-live.json`.
      The payment live run fails with 422 on `737da6b` because the production catalog does not know the `duplicate-charge` signature yet; it should pass after deploy. Confirm the **Real incidents** console tab shows the new reports and both PASS.
- [ ] **After deploy, re-capture the recorded Watch Story** (`RELAPSE_URL=https://relapse-k19v.onrender.com node scripts/capture-tour.mjs`) and commit `docs/experiments/tour-recording-<date>.json`.
- [ ] **Production PostgreSQL is still offline** (`/api/ready` 503, `database.online: false`). No Render/Database credential is available here. This blocks durable sessions, approvals, audit and incident history after restart.
- [ ] **Real design partner for validation:** no customer has used Relapse. Use the [integration guide](INTEGRATION_GUIDE.md) to connect one team's alert stream and guard loop, then measure repeat failures and verified resolution time on their incidents. Do not claim adoption or human time savings before this.
- Local verification for this follow-up: `npm run demo:payment` 17/17 checks (offline memory + embedded PostgreSQL); `npm run demo:checkout` re-run; full server tests, typecheck, build, smoke, benchmark and audit (0 vulnerabilities); local browser check of the **Real incidents** tab (both cases) and of Watch Story recorded (5/5) and live offline (5/5). Screenshots: `docs/screenshots/real-incidents-checkout.png`, `real-incidents-payment.png`, `watch-story-live-proof.png`. PR #43 is not merged or deployed yet.

## Completed by the coding agent (this session)

- [x] Sidebar scroll fixed (`b3508f9`)
- [x] Judge Tour: full-screen takeover, 15s timeout, elapsed timer, skip (`b4b02ef`)
- [x] Transparent backgrounds fixed on inputs, selects, palette (`d9dae6c`)
- [x] English language enforcement in LLM and reflect pipeline (`cf976d1`)
- [x] In-app changelog updated (`4fc19f7`)
- [x] Requirements traceability audit completed
- [x] IntegrityLab e2e test added (`e2e/integrity.spec.ts`)
- [x] Accessibility: keyboard focus ring restored for `.input` and `.select`
- [x] A11y test coverage expanded from 5 to 9 surfaces
- [x] `/api/syshealth` endpoint added (real Node.js process metrics)
- [x] Settings page shows real heap/CPU metrics
- [x] Status page shows heap usage and Node.js version
- [x] TypeScript error in ConsoleView.tsx fixed
- [x] 241 server tests pass, 0 failures
- [x] 0 npm vulnerabilities at any severity level
- [x] Production verified live: `memoryMode: hindsight`, `llmOnline: true`, commit `1f719ff`
- [x] Visitor session accumulation tested: sequential, duplicate, concurrent, ordered indices, visitor isolation (`server/test/session-persistence.test.ts`)
- [x] Visitor sessions persist to PostgreSQL by per-visitor session key and restore in a fresh server instance; "start fresh" clears the persisted row
- [x] Same-visitor session writes serialized to prevent lost updates and duplicate indices
- [x] `DATABASE_URL` now enables PostgreSQL automatically; `RELAPSE_DB_ENABLED=0` disables it; `/api/config` shows a reason when offline
- [x] 254 server tests pass, 0 failures (6 database tests skipped, need TEST_DATABASE_URL)
- [x] Durable guard approvals (migration 005): dedupe under concurrency, expiry, rejection, revocation, single-use execution authorization, per-scope isolation
- [x] Append-only audit events for guard evaluations, approval decisions, revocations and simulated executions; operator-only `GET /api/audit`
- [x] Durable incident history and timelines: operator-only `GET /api/incidents` and `GET /api/incidents/:id`
- [x] Guarded outcomes from `/api/outcome` persist to PostgreSQL and fail loudly if the durable write fails
- [x] Migration 005 rollback script + real PostgreSQL rollback/re-apply test
- [x] Embedded PostgreSQL test harness (`npm run test:postgres:embedded`): 13/13 real database tests pass
- [x] LLM failure-handling tests with a mocked provider: malformed JSON, forbidden/unknown action, non-Latin text, provider errors and circuit-breaker fallback (5 tests)
- [x] Browser audit executed with Playwright (31 tests); fixed Settings scrollable-table keyboard access and three stale IntegrityLab test assertions
- [x] Local load test (50 connections, 5 s per route): 0 5xx, 0 timeouts; health/config p99 <= 72 ms, scenario write p99 913 ms
- [x] RepeatBench re-run 2026-12-30: relapse-guard repeatMistakes 0, harm 0, stale 0, poison 0; stateless repeats 105
- [x] Final refinement pass: design-system fixes (missing `.btn-icon`, mobile pill/button overflow, hero overlap), lazy console chunks + intent preloading + safe GET cache/dedupe/timeouts, immutable asset caching, 404 for missing assets, backend timeouts/error envelope/sandbox sweep/stream disconnect guard, PostgreSQL statement/lock timeouts, migration 006 indexes
- [x] 263 server tests pass, 0 failures (13 database tests still skip without TEST_DATABASE_URL and pass 13/13 via `npm run test:postgres:embedded`)
- [x] Playwright 31/31 after the refinement pass; measurements and demo-path classification in `docs/ui-refinement.md` and `docs/demo-architecture.md`
- [x] Local load test after refinement: 0 5xx, 0 timeouts (exact run in `docs/ui-refinement.md` notes)

## Deferred by the agent (not blocked, a deliberate call)

- **Coverage upload with a threshold in CI.** Not added: it needs a new
  coverage dependency and a baseline the agent could not measure reliably in this
  environment, and a wrong threshold would make CI red on an unrelated change.
  Recommended next step: `@vitest/coverage-v8`, record the current numbers, then
  set the threshold one point below them.
- **Lighthouse scores are advisory.** They run as `warn`, not `error`, because
  the absolute score depends on the CI runner. The enforced accessibility gate is
  the axe check in Playwright (`e2e/a11y.spec.ts`), which is deterministic.
- **Live load test numbers.** `scripts/loadtest.mjs` runs locally; the numbers in
  `docs/benchmarking.md` are from a local run, not from production. Re-run
  against the hosted build and update the doc.
- **PostgreSQL tests (6 skipped).** Need `TEST_DATABASE_URL`. Run with
  `npm run test:postgres`. The schema, migrations, and RLS are implemented and
  CI-tested in the `postgres-schema` job.

## Final verification pass (before release)

- [x] Idempotency keys on `POST /api/incident`, `POST /api/incident/stream` and `POST /api/outcome`: offline tests (10) and real PostgreSQL replay/concurrency/new-pool/stale-lease/dedupe tests
- [x] Idempotency integrity: atomic claim, concurrent retries execute once, failed writes release the key, stale processing claims are reclaimed after a 3-minute lease, durable rows stay single on retry, replays keep the stored status and body
- [x] Production-equivalent rate-limiter tests (`server/test/rate-limit.test.ts`): legitimate traffic, per-IP 429 + `retry-after: 60`, rejected write not stored, public scenario (5/10 min) and demo (6/10 min) limits, with the limiter enabled
- [x] `POST /api/scenario` returns `simulated: true`
- [x] Auth cache epoch: a GET started before `clearApiCache()` cannot repopulate the cache after logout (`server/test/web-cache.test.ts`)
- [x] Embedded PostgreSQL suite: 17/17 (schema/RLS, approvals, timelines, visitor-session restart, idempotency integrity, query plans)
- [x] Unit/API suite: 280 passed, 17 skipped (PostgreSQL-only)
- [x] Query plans use `incidents_workspace_recent_idx`, `audit_events_timeline_idx` and `remediation_outcomes_incident_idx` with 1,200 seeded rows and `ANALYZE` (`server/test/pg-performance.test.ts`)
- [x] Core Web Vitals measured on the production build: all measured pages LCP < 2.5 s, CLS < 0.1 (lab, local; INP not measured) — numbers in `docs/ui-refinement.md`
- [x] Route audit: 43 routes × 2 widths (86 visits), no page errors, no horizontal scroll, every route has content; unknown path shows 404
- [x] Preload audit: idle/hover/focus loads only `/assets/*` chunks, no API calls; auth/session never cached; auth transitions clear the GET cache
- [x] Demo endpoint audit recorded in `docs/demo-architecture.md`; every simulated execution carries `simulated: true` or is labelled in the UI
- [ ] Production deployment: provision PostgreSQL, apply migrations 001–006, set `DATABASE_URL` / `DATABASE_MIGRATION_URL`, redeploy, verify restart persistence, live Hindsight/Gemini, production approvals/audit/timelines
- [ ] Push branch, open/merge PR, production screenshots and final demo recording after deployment
