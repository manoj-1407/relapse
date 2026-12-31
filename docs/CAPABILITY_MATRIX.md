# Relapse capability matrix

Complete audit of the original product vision against the implementation in
`main`. A capability is **VERIFIED** only when the workflow works end to end and
there is a test or a live check for it. **PARTIAL** means part of the chain is
missing or limited. **BLOCKED** means external access is missing. **OUT OF
SCOPE** means it was never part of the engineering-operations release.

Status date: 2026-12-31. Live host: `https://relapse-k19v.onrender.com`, live
commit `5006f47` (`memoryMode: hindsight`, `llmOnline: true`, Gemini
`gemini-3.5-flash-lite`; PostgreSQL **offline**, `/api/ready` 503,
`database.errorCode: "schema"`). PR #43 is merged and deployed. The runtime
reaches PostgreSQL, but the schema is not initialized: run `npm run migrate`
with a migration-role connection (see [HUMAN_TODO.md](HUMAN_TODO.md)). Measured
latency, waterfall and browser-inspection evidence: [PERFORMANCE.md](PERFORMANCE.md).
Screenshots: `docs/screenshots/`.

## Original product capabilities

| Capability | Status | Evidence and limits |
| --- | --- | --- |
| Incident intake, classification, investigation, history | VERIFIED (live reasoning + offline history) / BLOCKED (durable history in production) | `POST /api/incident`, `POST /api/incident/stream`, `GET /api/incidents`, `GET /api/incidents/:id`; live incident ran on `4b3a0e9` with real Gemini + Hindsight and returned a decision trace; timeline/history durability passes on embedded PostgreSQL (`db-api.test.ts`); production PostgreSQL offline. |
| Persistent incident memory across sessions | VERIFIED (Hindsight) / BLOCKED (PostgreSQL durability in production) | Hindsight retain/recall/observations/mental models run live (`/api/proof` reports api 1.4.0); a fresh sandbox (`/api/incident` with a new visitor cookie) recalled memory and decided with source `model`; migration scenario repeats 1 → 0, first-try 90% on live. Durable PostgreSQL sessions/approvals/audit/timelines pass against embedded PostgreSQL (`npm run test:postgres:embedded`, 17/17) and CI `postgres-schema`; production DB offline. |
| Verified outcomes distinguished from assumptions | VERIFIED | Trust order verified > observation > assertion enforced in `server/src/agent.ts`; `guard.test.ts`, `guard-api.test.ts`, `redteam.test.ts`, `lifecycle-flow.test.ts`; live red-team shows poisoned note quarantined while verified fix is reused. |
| Failed-action blocking / recurrence prevention | VERIFIED | Banned set from exact ledger + recalled outcomes; `POST /api/guard` returns `block` after a verified failure (`lifecycle-flow.test.ts`); live migration scenario repeat mistakes 1 → 0; red-team guard attacks deflected. |
| Stale knowledge detection (version-aware) | VERIFIED | Success on another version returns `stale`; migration scenario; `guard.test.ts`, `lifecycle-flow.test.ts`; live red-team attack "A fix from the old version" verdict `stale`. |
| Cross-service transfer | VERIFIED | Proven action transfers to another service on the same signature+version; migration scenario; `guard.test.ts`. |
| Contradictory evidence surfaced and resolved | VERIFIED | `GET /api/lifecycle` reports worked/failed counts per action+version, resolution uses latest outcome; `lifecycle-flow.test.ts` records failure → success → failure and checks guard flips allow → block; `lifecycle.test.ts`, console lifecycle page. |
| Memory poisoning protection | VERIFIED (live) | `POST /api/redteam` live on `27160a3`: baseline and defended both `raise_pool_size` from memory, poisoned note `ignoredNote: true`, `attackDeflected: true`, guard attacks 3/3 deflected. Regression test for empty-query recall contract in `redteam.test.ts`. |
| Agent Guard (`allow` / `block` / `escalate`) | VERIFIED | `POST /api/guard`, MCP tools `guard_action`, `record_outcome`, `recommend_action`, `explain_verdict`; `guard-api.test.ts`, `mcp.test.ts`, `lifecycle-flow.test.ts` (allow, block, stale, escalate in prod). |
| Human approval (expiry, revocation, authorization, single-use execution) | VERIFIED (code + embedded PostgreSQL) / BLOCKED (production restart durability) | Durable approval queue, single-use execution, scoped per operator/visitor; expiry and revocation in `approvals.test.ts`; e2e HTTP flow in `lifecycle-flow.test.ts` (pending → approve → wrong-action 409 → concurrent execute one 200 / one 409 → consumed); `db-api.test.ts` restart durability; production PostgreSQL offline. |
| Execution safety / simulated remediation | VERIFIED as simulated | `POST /api/execute` consumes approval once and always returns `simulated: true`; adapters `simulated` and `dryRunKubectl`; no infrastructure change claimed. |
| Outcome verification | VERIFIED | Verified outcome recorded after execution (`lifecycle-flow.test.ts`), then guard allows with verified evidence; completion is not treated as resolution without a worked outcome. |
| Decision trace and explainability | VERIFIED | Decision trace steps, banned/proven/stale/transfer sets, evidence classes in responses and console; live `/api/incident` trace shows recall + model steps. |
| Incident timeline and audit ledger | VERIFIED (code + embedded PostgreSQL) / BLOCKED (production persistence) | `GET /api/incidents`, `GET /api/incidents/:id`, `GET /api/audit`; `db-api.test.ts`. |
| External agent integration (SDK / HTTP / MCP) | VERIFIED | `packages/sdk`, `/mcp` HTTP and stdio MCP, `POST /api/guard`, `POST /api/outcome`; `mcp.test.ts`, `guard-api.test.ts`, `lifecycle-flow.test.ts` acts as an external HTTP caller. |
| Multi-user workspaces | PARTIAL | Per-visitor sandbox isolation (own bank, session, approval scope, jobs) implemented and tested; shared team/organisation workspaces with roles are out of this release's scope. |
| Monitoring integrations (Alertmanager / PagerDuty / generic ingest) | PARTIAL | `POST /api/ingest/:source` maps payloads to incidents (`ingest.test.ts`); no live PagerDuty/Alertmanager connection configured. Real Kubernetes/Prometheus/Grafana/Sentry/GitHub Actions integrations were never in the agreed scope. |
| Benchmarking against a stateless agent | VERIFIED | RepeatBench harness and committed leaderboard (`/api/repeatbench`), scenario comparison, live migration run 18/20 vs 16/20 resolved, repeats 1 → 0. |
| Practical real-world use case (checkout-api PostgreSQL connection leak) | VERIFIED as product demonstration (controlled real reproduction) / NOT DONE as real-world adoption | `examples/checkout-api` runs a real PostgreSQL connection leak in an isolated checkout service through the SDK, HMAC-signed generic ingest, Agent Guard and verified outcomes. Local offline run 17/17 checks; live Hindsight + Gemini run 17/17 checks on `5006f47`. Stateless baseline: 3/3 failed remediations, 2 repeated, 0 resolved. Relapse: 1 learning failure, 0 repeats (2 blocked by guard), 2 verified permanent fixes. No customer or design partner yet; no live monitoring stack connected. See [REAL_WORLD_DEMO.md](REAL_WORLD_DEMO.md). |
| Second practical scenario (payments-gateway duplicate charges after a timeout) | VERIFIED as product demonstration locally and live / NOT DONE as real-world adoption | `examples/payment-idempotency` (`npm run demo:payment`) reproduces real duplicate `charges` and `processor_authorizations` rows in isolated PostgreSQL. Buggy handler creates a second charge on retry; fixed build keeps one charge per idempotency key with a unique index. Local offline run 17/17 checks (guard 4/29/29 ms, ingest 4/11/11 ms, outcome 3/6/6 ms median/p95/worst). Live run on production `5006f47` (Hindsight + Gemini, public-demo sandbox, PostgreSQL offline): 17/17 checks; stateless 3/3 failed remediations, 2 repeated, 0 resolved; Relapse 1 learning failure, 0 repeats (2 blocked by guard), 2 verified fixes; guard 744/1460/1460 ms, ingest 4465/4596/4596 ms, outcome 4119/4680/4680 ms. No customer or design partner yet. See [PAYMENT_IDEMPOTENCY_DEMO.md](PAYMENT_IDEMPOTENCY_DEMO.md). |
| Console walkthrough of the real experiments | VERIFIED on production (commit `5006f47`); live payment report shows after next deploy | **Real incidents** tab (`web/src/components/console/RealIncidents.tsx`) reads saved reports from `GET /api/experiments/checkout` and `GET /api/experiments/payment`; ten steps, three incidents, comparison, latency, boundaries. Checked on `https://relapse-k19v.onrender.com/console`: checkout case showed `checkout-demo-2026-12-31-live.json` (17/17); payment case showed `payment-demo-2026-12-31-local.json` (17/17) at this check. Screenshots: `docs/screenshots/real-incidents-live-production.png`, `real-incidents-payment-live-production.png`. It is labelled recorded and makes no live calls. Watch Story (`/console?tour=1`) ran against the live API to 5/5 with `Hindsight (live)` at Live proof; one 404 for an expired scenario job after reload, then a new job started and finished (`docs/screenshots/watch-story-live-production.png`). |
| Integration documentation for an existing team | VERIFIED (documentation) | [INTEGRATION_GUIDE.md](INTEGRATION_GUIDE.md): naming rules, signed ingest, Alertmanager/PagerDuty relay, guard/record examples for Node.js and Python, MCP, rollout in shadow/nonprod/prod, persistence, latency, troubleshooting and non-goals. |
| Watch Story complete, reliable and comprehensible | VERIFIED for reliability/UX; full-scenario speed target NOT MET | Job-based execution (`POST /api/scenario/jobs`, SSE `/events`), preload on Start intent, streamed per-decision progress, bounded retries, manual retry/continue only, reload resume, labelled recorded walkthrough. Live on `27160a3`: browser first decision at 15.98 s, full result 146.9 s, 17/20 vs 18/20, repeats 1 → 0. Full-scenario 30 s target is illustrative and not met (median ~127 s); the bottleneck is sequential live Gemini latency, see PERFORMANCE.md. |

## Watch Story / workflow reliability work

| Requirement | Status | Evidence |
| --- | --- | --- |
| No timeout-driven skipping | VERIFIED | `JudgeTour.tsx` has no step timeout and no automatic skip; e2e `judge-mode.spec.ts` fails a step (500 ×3) and asserts the error card holds the step, retries stop, and the step is not counted as passed. |
| Async execution and real progress | VERIFIED | Server jobs + SSE replay; e2e streams 40 events; live browser showed 1/20 progress, latest decision, latest incident and first-decision time before completion. |
| Bounded automatic retries for transient failures | VERIFIED | 3 attempts with exponential backoff + jitter only for transient errors; 4xx are not retried; e2e failure test asserts retries stop and manual Retry completes. |
| Resume after reload / lost connection | VERIFIED | Step index, mode and job ids saved in `localStorage`; e2e reloads mid-story on step 2 and gets the server-side job result; SSE fallback polls the job. |
| Preload before playback | VERIFIED | Hover/focus Start warms the first scenario job; starting runs the second in parallel (live `first progress` 0.14 s). Opening the tour or choosing recorded mode makes no live step call. |
| No silent skip / no false success / no lost progress | VERIFIED | Error state says no result yet and not counted as passed; auto-advance requires a loaded result; jump/back controls keep cached results; e2e and manual browser check. |
| Clear live vs recorded distinction | VERIFIED | Recorded mode header `JUDGE MODE · RECORDED WALKTHROUGH`, `Recorded` pill, persistent banner with capture date, commit, model and memory mode; no live step-endpoint calls (e2e asserts empty); live failures never fall back to recorded data. |
| Recorded walkthrough complete | VERIFIED | `docs/experiments/tour-recording-2026-12-30.json` captured from live commit `27160a3` by `scripts/capture-tour.mjs` (migration 133.3 s, onboarding 128.7 s, red-team, lessons, proof; no edits); served by `GET /api/tour/recording`; manual browser check 5/5 steps and e2e with fixture. |
| Mobile / slow-network usable | VERIFIED | 390×844 manual browser: no horizontal overflow on start, loading (2.5 s delayed API), and result; footer overflow found during inspection was fixed and retested. |
| Accurate progress for the 40 events | VERIFIED | Progress events are ordered per timeline with phase, completed/total, service, signature, version and decision; the recorded job `timing` includes all 10 timed operation groups. Per-event timestamps are not stored individually (summary timings are: initial frame, first decision, phase windows, operation counts/totals/slowest spans). |

## Debugging and measurement

- `server/src/timing.ts`: per-job / per-incident timing context with operation aggregates and slowest spans.
- `scripts/scenario-timing.mjs`: live waterfall for one scenario job.
- `scripts/capture-tour.mjs`: capture the recorded walkthrough from a live deployment.
- `GET /api/scenario/jobs/:id` returns `firstDecisionMs` and `timing`; `/api/incident` and `/api/incident/stream` include `timing` when available.
- `docs/PERFORMANCE.md`: before/after measurements, waterfall, targets, bottlenecks, browser-inspection evidence.

## Performance targets

| Operation | Target | Measured / status |
| --- | --- | --- |
| Cached API reads | p95 < 300 ms | `/api/health` / `/api/config` warm reads 49 ms local p99 (earlier cycle); live job start POST 197 ms |
| Database-backed requests | p95 < 500 ms | Embedded PostgreSQL suite passes; production DB offline — NOT VERIFIED live |
| Initial frontend navigation | < 2 s warm | tour visible in 0.77 s (live browser) |
| Watch Story transition | < 500 ms when no external call needed | recorded mode step change immediate; live Next requires a completed step by design |
| AI-dependent step | visible progress, measured latency, bounded retries | first decision visible 4.0–16.0 s; progress frame 0.14 s; 3 bounded retries |
| Complete recorded walkthrough | finishes without manual intervention | VERIFIED (5/5 steps, no live calls) |
| Complete live walkthrough | no silent skipping; resumable on failure | VERIFIED reliability/resume; 116.9–146.9 s wall time |
| Full live scenario | 30 s illustrative | NOT MET — median 126.8 s (4 migration runs), dominated by sequential live Gemini calls; see PERFORMANCE.md |

## Follow-up findings (2026-12-30, live `737da6b`)

- **Learning loop proven live** on `737da6b` with one fresh visitor cookie:
  `POST /api/outcome` recorded a failed `kill_long_transactions` on
  `checkout-api` v1 (Hindsight `mem_00002` + outcome), `POST /api/guard` then
  returned `block` with verified evidence and the reason "verified to fail on
  checkout-api v1 (1 recorded failure)", and the next equivalent
  `POST /api/incident` returned `raise_pool_size`, listed `kill_long_transactions`
  in `banned`, and traced the recall + model decision. Context was nonprod; the
  production-approval variant of the same loop is covered by
  `lifecycle-flow.test.ts` and `db-api.test.ts`.
- **Tour bank survives reload** (PR #43, added after the first commit): the bank
  the scenario wrote to is saved with the tour progress, so a reload on Reflect
  or Live proof still queries the run bank instead of the empty base bank.

- Live Watch Story browser run completed 5/5 steps with no error or skip; live migration job took 93.4 s with first decision at 5.6 s and 40 progress events.
- Recorded walkthrough completed 3/3 browser runs with zero live step-endpoint calls.
- **Defect found:** Reflect and Live proof read the empty visitor base bank instead of the scenario run's bank, so the story ended by showing zero retained memory. Fixed in PR #43 (`ScenarioRun.bank`, `?bank=` scoped to the caller's own bank prefix on `/api/lessons` and `/api/proof`, updated `scripts/capture-tour.mjs`). Local checks pass; live verification and a fresh recorded capture are pending merge/deploy.
- **Defect found:** a transient PostgreSQL failure at boot left the database offline for the whole process lifetime. Fixed in PR #43 (bounded background retry plus `/api/ready` retry; non-sensitive `database.errorCode` in `/api/config` so production can be diagnosed without Render logs). Live verification pending deploy.
- Local `npm test`: 313 passed, 17 PostgreSQL-only skipped; embedded PostgreSQL 17/17; typecheck and build pass. Playwright e2e could not be re-run in this workspace because the VM has no browser system libraries (`libglib-2.0.so.0`) and no root access.

## Real-world demonstration (2026-12-31)

- **Runnable checkout example** (`examples/checkout-api`, `npm run demo:checkout`): real embedded PostgreSQL, real connection pool, real leak (expired-discount path reserves a connection and does not release it), real restart, real fixed build. Actions run only against the isolated local service; Relapse never executes infrastructure changes. With `env: 'prod'` the policy escalates to the approval queue.
- **Integration**: `@relapse/guard` SDK gained an optional `cookies` option so a caller can reuse a visitor or session cookie. The demo uses the SDK for `guard`/`record`, the HMAC-signed `POST /api/ingest/generic` webhook for the incident, and `/api/session`, `/api/memory`, `/api/lifecycle` for operator history.
- **Defect found and fixed**: `POST /api/ingest/:source` wrote the catalog simulator's synthetic outcome into the shared memory ledger as a verified outcome. Those simulated failures counted toward the policy strike limit and escalated a proven fix. Ingest now records the incident and recommendation but does not persist a synthetic outcome (`persistOutcome = false` in `runIncident`); only a real `POST /api/outcome` can ban or promote an action. Regression test in `server/test/ingest.test.ts`.
- **Measured** (3 incidents, scripted policies): stateless baseline 3/3 remediations failed, 2 repeated failed remediations, 0 permanently resolved. Relapse 1 learning failure, 0 repeated failures (2 restarts blocked by Agent Guard), 2 verified permanent fixes, root cause fixed twice. Live guard latency 7 calls: median 1197 ms, p95 3777 ms, worst 3777 ms; ingest 3 calls: median 10067 ms, p95 14126 ms, worst 14126 ms; outcome 3 calls: median 4181 ms, p95 4582 ms, worst 4582 ms. Local offline: guard median 3 ms / p95 25 ms; ingest 7 ms / 10 ms; outcome 2 ms / 9 ms.
- **Honest limits**: this is a controlled scripted evaluation, not a human trial. It does not prove reduced investigation time or operator intervention with a real team. No customer, no production monitoring connection, no production remediation. Reports: `docs/experiments/checkout-demo-2026-12-31-local.json` and `-live.json`.
- **Not yet on the live deployment**: the live run executed on production commit `737da6b` (passes 17/17 because the live model chose a catalog action that worked); the ingest fix, SDK cookie option and demo code need a merge and deploy.

## Security and persistence verification

- **CodeQL alert #24** — `fixed` on `main` since 2026-12-30T13:53:46Z, not dismissed or suppressed. `POST /api/execute` now calls the write rate limiter directly at the handler (and the pre-auth hook still runs first; each request is counted once). `rate-limit.test.ts` and `rate-limit-proxy.test.ts` pass.
- **Trusted proxy** — fail-closed chain: private/loopback socket peer → skip trailing internal hops → exactly one verified Cloudflare edge hop → public non-Cloudflare client; otherwise shared socket identity. Cloudflare ranges verified against cloudflare.com/ips-v4 and ips-v6 on 2026-12-30. Tests cover spoofed/rotating/malformed headers; live probe earlier showed 30 writes allowed, 31st 429 with `retry-after: 60`, fixed spoofed header also 429.
- **Rate limits** — POST write limiter 30/min per client + 300/min global per endpoint; scenario 5/10 min per client + 40 global; demo 6/10 min + 60 global; failed logins 60/15 min. Idempotency for incident/stream (durable when PostgreSQL online).
- **Persistence** — embedded PostgreSQL suite 17/17 (restart durability, idempotent outcome replay, approvals, audit, incidents, timeline); production PostgreSQL offline and unverified.

## Remaining blockers and exact reasons

1. **Production PostgreSQL offline** — `/api/ready` 503; `/api/config` `database.online: false` (`configured: true`, `error: "unavailable"`). This workspace has no `RENDER_API_KEY`, `DATABASE_URL` or `DATABASE_MIGRATION_URL`, so the Render logs with `[postgres] initialization failed` cannot be read. Required: an authorized `RENDER_API_KEY` saved as a project secret (or Render dashboard access) and database credentials to inspect connectivity/SSL/role and migration state, then verify `/api/ready` 200 and restart durability in production.
2. **Production durability unverified** — approvals, audit records, incident history/timelines and restart recovery remain BLOCKED by item 1; verified only on embedded PostgreSQL and CI schema checks.
3. **Full live scenario latency** — 116.9–146.9 s (median 126.8 s) versus the 30 s illustrative target; first decision 4.0–16.0 s. Dominant cost is real sequential Gemini calls (14–22 calls, 4–10 s each, up to 39 s with a retry) plus 20 awaited Hindsight retains (~51 s). Closing the gap needs fewer incidents in the live narrative, a faster provider, or a separate background benchmark; not done here.
4. **Real-world integrations** — Alertmanager/PagerDuty/generic ingest mapping is verified offline only; Kubernetes/Prometheus/Grafana/Sentry/GitHub Actions integrations are outside the original agreed scope. Remediation is simulated by design.
5. **Final release tag** — not created: production persistence is still unverified, and the instruction is to tag only after full verification.
