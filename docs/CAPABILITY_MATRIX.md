# Relapse capability matrix

Complete audit of the original product vision against the implementation in this
branch. A feature is **VERIFIED** only when the workflow works end to end and
there is a test or a live check for it. **PARTIAL** means part of the chain is
missing or limited. **BLOCKED** means external access is missing. **OUT OF
SCOPE** means it was never part of the engineering-operations release.

Status date: 2026-12-30. Live host: `https://relapse-k19v.onrender.com`
(`memoryMode: hindsight`, `llmOnline: true`, Gemini; PostgreSQL offline).

## Original product capabilities

| Capability | Status | Evidence and limits |
| --- | --- | --- |
| Persistent incident memory across sessions | VERIFIED (Hindsight) / BLOCKED (PostgreSQL durability in production) | Hindsight retain, recall, observations and mental models run live (`/api/proof` reports api 1.4.0). Durable PostgreSQL sessions, approvals, audit and timelines pass against a real embedded PostgreSQL server (`npm run test:postgres:embedded`) and CI `postgres-schema`. Production PostgreSQL is offline (`/api/ready` 503); no Render logs or database credentials are available in this workspace. |
| Verified outcomes distinguished from assumptions | VERIFIED | Trust order verified > observation > assertion is enforced in `server/src/agent.ts`; tested in `guard.test.ts`, `guard-api.test.ts`, `redteam.test.ts`. |
| Failed-action blocking | VERIFIED | Banned set built from exact ledger + recalled outcomes; `POST /api/guard` returns `block`; `guard-api.test.ts`. |
| Stale knowledge detection (version-aware) | VERIFIED | Success on another version returns `stale`; migration scenario demonstrates it; `guard.test.ts`. |
| Cross-service transfer | VERIFIED | Same signature and version proven on another service transfers with lower confidence; migration scenario (`payments-gateway`, `inventory-api`); `guard.test.ts`. |
| Memory poisoning protection | VERIFIED | `/api/redteam` proves note cannot ban a verified fix or promote an unproven one; guard attacks deflected; 7 tests in `redteam.test.ts`. |
| Agent Guard (`allow` / `block` / `escalate`) | VERIFIED | `POST /api/guard`, MCP tools `guard_action`, `record_outcome`, `recommend_action`, `explain_verdict`; `guard-api.test.ts`, `mcp.test.ts`. |
| Human approval | VERIFIED (code + embedded PostgreSQL) / BLOCKED (production restart durability) | Durable approval queue, single-use execution, scoped per operator/visitor; `approvals.test.ts`, `db-api.test.ts`. |
| Decision trace and evidence provenance | VERIFIED | Decision trace steps, banned/proven/stale/transfer sets, evidence classes in responses and console. |
| Incident timeline and audit ledger | VERIFIED (code + embedded PostgreSQL) / BLOCKED (production persistence) | `GET /api/incidents`, `GET /api/incidents/:id`, `GET /api/audit`; `db-api.test.ts`. |
| Outcome verification and simulated execution | VERIFIED as simulated | `POST /api/execute` consumes an approval once and always returns `simulated: true`; adapters are `simulated` and `dryRunKubectl` (prints, never runs). No real infrastructure change is claimed. |
| MCP and TypeScript SDK integration | VERIFIED | `packages/sdk`, stdio and HTTP MCP mounts, documented in `docs/GUARD.md`; tests in `mcp.test.ts`. |
| Multi-user workspaces | PARTIAL | Per-visitor sandbox isolation (own bank, session, approval scope, jobs) is implemented and tested. Shared team/organisation workspaces with roles are not part of this release. |
| Monitoring integrations | PARTIAL | `POST /api/ingest/:source` maps generic, Alertmanager and PagerDuty payloads to incidents; mapping is verified in `ingest.test.ts`; no live PagerDuty/Alertmanager connection is configured. |
| Benchmarking against a stateless agent | VERIFIED | RepeatBench harness and committed leaderboard (`/api/repeatbench`), coding-agent comparison, scenario comparison. |
| Watch Story reliable from start to finish | VERIFIED (live, commit `60df956`, 2026-12-30) | Root cause: live scenario run took longer than the 30 s Render proxy timeout (one live call returned 502 at 30.1 s) and `/api/redteam` took 12.6 s against a 15 s client timeout. Fix: scenario steps run as resumable server jobs with streamed progress (`POST /api/scenario/jobs`, `GET /api/scenario/jobs/:id`, `.../events`), the tour has no auto-skip and no short timeout, transient failures retry with bounded backoff, and the current step resumes after reload. Live check: job started in 261 ms (HTTP 202), SSE streamed 40 progress events (first at 1.07 s) and finished in 135.7 s with no timeout, both timelines reported, `simulated: true`, repeats 1 → 0, resolved 17 → 19; polling the job returned the same result; `/api/redteam` now 7.4 s. Browser e2e passed in CI (`verify`); the local VM could not launch Chromium (missing `libglib-2.0.so.0`). |

## Watch Story / workflow reliability work in this branch

| Requirement | Status | Where |
| --- | --- | --- |
| No timeout-driven skipping | DONE (code) | `web/src/components/console/JudgeTour.tsx` removes the 15 s race and the automatic Skip button. Failures show Retry; moving on is an explicit manual choice. |
| Async execution and live progress | DONE (code) | `server/src/engine.ts` reports per-incident progress; `server/src/server.ts` runs jobs and streams SSE progress with replay of progress history. |
| Resume after reload / lost connection | DONE (code) | Tour stores step index and job ids in `localStorage`; SSE fallback polls the job; job results kept 15 minutes. |
| Bounded retries with backoff and jitter | DONE (code) | Tour retries transient errors up to 3 attempts with exponential backoff and jitter. |
| Parallel independent work | DONE (code) | Stateless and memory timelines run concurrently; both tour scenario jobs start together; recall calls inside one decision run concurrently; the three guard attacks run concurrently. |
| Required step never reported as successful when skipped | DONE (code) | Error state states "no result yet, not counted as passed"; auto-advance requires a loaded result. |
| Stable result semantics | DONE (tests) | `server/test/scenario-jobs.test.ts`, `server/test/engine.test.ts`, `server/test/redteam.test.ts`; live pending. |
| Slow/unavailable dependency tests | PARTIAL | Retry, timeout, abort and reconnect paths are implemented; automated tests cover job state, isolation and SSE replay. No fault-injected live test for a stalled Hindsight call was run. |

## Performance targets (proposed vs measured)

External model latency cannot be guaranteed. Measured numbers below are from
earlier local runs or single live probes; they are not a production latency
benchmark.

| Operation | Target | Measured / status |
| --- | --- | --- |
| Frontend interaction | < 200 ms | In-app console navigation 162–341 ms (local, `docs/ui-refinement.md`). Not re-measured for the new tour. |
| Incident history retrieval | < 500 ms | Local p99 for health/config 49 ms; scenario POST p99 419 ms after refinement (local). Production DB history is BLOCKED. |
| Guard policy evaluation | < 100 ms | Pure in-process evaluation; included in guard call. |
| Memory retrieval | < 2 s | Live `/api/proof` 1.1 s; `/api/lessons` 3.7 s (single probes, 2026-12-30). |
| Initial streaming feedback | < 1 s | SSE `/api/incident/stream` sends a stage frame before the first model call; scenario job streaming starts with an immediate state + progress replay. |
| Complete AI reasoning | < 15 s normally | Live red-team call 12.6 s before parallelisation; live scenario exceeded 30 s and was the defect fixed by background jobs. |
| Watch Story | No unrecoverable timeout or lost progress | Live on `60df956`: start 261 ms, first progress 1.07 s, complete run 135.7 s, 40 progress events, no timeout, no skipped step. Still long because live model and Hindsight calls dominate; progress is visible and resumable. |

## Remaining blockers

1. **Production PostgreSQL** — obtain the `[postgres] initialization failed`
   error from Render logs with a `RENDER_API_KEY`, verify connectivity/SSL/role
   and migration state (001–006), then confirm `/api/ready` 200.
2. **Production acceptance checks** — restart persistence, live Hindsight/Gemini
   end-to-end incident, approval → simulated execution, audit/timeline, demo,
   screenshots, final release tag.
3. **CodeQL alert #24** — still open. The handler-level limiter is applied in a
   global `onRequest` hook that CodeQL does not model. The fix is verified by
   tests and live probing; the alert is not dismissed or suppressed.
4. **Real-world validation** — a recurring infrastructure failure replayed
   with and without memory on the deployed system, with the failed remediation
   recorded and then blocked. Simulated remediation remains explicitly labelled.
