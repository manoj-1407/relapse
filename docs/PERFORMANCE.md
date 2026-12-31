# Relapse performance report — Watch Story and incident decisions

Date: 2026-12-30. Live host: `https://relapse-k19v.onrender.com`.
Measured on commits `4b3a0e9` and `27160a3` (single Render instance, live
Gemini `gemini-3.5-flash-lite`, live Hindsight 1.4.0, PostgreSQL offline).

This report separates three questions: how fast the first **useful decision**
appears, how long the **full benchmark scenario** takes, and where the time
actually goes. All numbers below are measured, not estimated. External model
latency varies between runs; ranges are shown where they matter.

## Summary

| Measure | Before (`60df956`) | After (`4b3a0e9` / `27160a3`) | Target | Status |
| --- | --- | --- | --- | --- |
| Scenario job start (`POST /api/scenario/jobs`) | 261 ms | 197 ms | UI feedback < 0.5 s | MET |
| First streamed progress frame | 1.07 s (state only, no decision) | 0.14 s in browser (state only) | < 1 s feedback | MET |
| First useful decision visible | not shown; first decision arrived with progress only after a full incident | 4.0 s, 5.4 s, 11.7 s, 15.98 s across 4 live migration runs (median 8.6 s, worst 16.0 s) | visible progress while AI runs; no fixed promise for model latency | MET (visible and measured) |
| Full migration scenario (20 incidents, both timelines) | 135.7 s | 116.9 s, 120.2 s, 133.3 s, 146.9 s (median 126.8 s, worst 146.9 s) | 30 s illustrative | NOT MET |
| Full onboarding scenario (20 incidents, both timelines) | not re-measured in this cycle | 111.9 s, 128.7 s | 30 s illustrative | NOT MET |
| Red-team (`POST /api/redteam`) | 7.4 s (result was degraded on live; see fix below) | live `attackDeflected: true`, guard 3/3 deflected | — | VERIFIED |
| Scenario job event count | 40 | 40 (20 per timeline) | — | MET |
| Live status on repeat | passes | same result from poll and stream; no duplicate run | — | MET |

The 30 s full-scenario target is **not met**. The measurement below explains
why: with live Gemini at 4–10 s per call (one call at 39 s including a failed
attempt and retry) and a 20-incident narrative whose memory decisions are
strictly sequential, the wall time is dominated by real model latency, not by
the application. The first useful decision now arrives in seconds and progress
is visible and resumable; the full comparison still takes about two minutes.

## Latency waterfall

Two live migration runs on `4b3a0e9` and `27160a3`. `firstDecisionMs` is the
time from job creation to the first completed incident decision delivered on
the progress stream. Operation totals are sums over concurrent calls, so they
can exceed wall time; they show cumulative cost, not wall-clock attribution.

### Run A — `4b3a0e9` (`scripts/scenario-timing.mjs migration`)

- Job start POST: 197 ms (HTTP 202). Total wall time: 116.9 s. `firstDecisionMs`: 5.4 s.
- Stateless timeline finished all 20 incidents by 21.0 s. Memory timeline ran from 5.5 s to 116.9 s and dominated wall time.
- Result: without memory 18/20 resolved, 1 repeated failed action, 5218 tokens; with Relapse 16/20 resolved, 0 repeats, 2982 tokens.

| Operation | Calls | Sum (s) | Max (ms) | Errors | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| `llm.chooseAction` | 22 | 120.6 | 11609 | 0 | 11 stateless (deduped from 20) + 11 memory; model calls dominate |
| `llm.provider.gemini-3.5-flash-lite` | 23 | 114.1 | 10570 | 1 | one provider attempt failed and was retried |
| `decide.with-memory` | 20 | 68.8 | 12002 | 0 | sequential per incident; 12–14 real model calls, proven/transfer/banned paths skip the model |
| `decide.stateless` | 11 | 66.3 | 10410 | 0 | deduplicated identical incidents, bounded concurrency 4 |
| `agent.record` / `hindsight.retain` | 20 | 47.8 | 3594 | 0 | awaited before the next incident so learning is real |
| `hindsight.recall` | 40 | 22.5 | 1145 | 0 | outcomes + notes, issued in parallel with list/observations |
| `hindsight.observations` | 20 | 11.3 | 997 | 0 | parallel inside recall |
| `hindsight.list` | 20 | 6.7 | 915 | 0 | exact outcome history, parallel inside recall |
| `hindsight.createBank` | 4 | 3.4 | 914 | 0 | bank provisioning |

### Run B — `27160a3` (recorded walkthrough capture, `scripts/capture-tour.mjs`)

- Migration: 133.3 s, `firstDecisionMs` 11.65 s, first progress frame 11.70 s. Operations: `llm.chooseAction` 22 calls / 94.3 s (max 11.07 s), `decide.with-memory` 20 / 82.3 s, `decide.stateless` 11 / 26.8 s, `hindsight.retain` 20 / 51.0 s (max 3.52 s), `hindsight.recall` 40 / 23.9 s, `hindsight.observations` 20 / 11.0 s, `hindsight.list` 20 / 5.9 s, `hindsight.createBank` 4 / 2.0 s.
- Onboarding: 128.7 s, `firstDecisionMs` 11.36 s. `llm.chooseAction` 14 calls / 128.5 s, including one provider attempt that failed after 21.0 s and a successful retry after 17.8 s (single call span 39.1 s). `hindsight.retain` 20 / 50.9 s, `hindsight.recall` 40 / 19.8 s.
- Results: migration repeats 1 → 0, first-try success 85%, 18/20 vs 17/20 resolved. Onboarding: both resolve 20/20; memory hits 0 → 20, tokens 4694 → 1656.

### Deployed browser run — `27160a3`

Headless Chromium at 1440×900 on the deployed tour (`/?tour=1`, reduced motion):
tour visible in 0.77 s, first decision text visible 15.98 s after Start
(slow model sample in this window), full first scenario result at 146.9 s.
Result displayed: without memory 17/20, 1 repeat; with Relapse 18/20, 0
repeats, 90% first-try. Screenshot: `docs/screenshots/tour-02-live-progress-desktop.png`,
`docs/screenshots/tour-03-live-result-desktop.png`.

## What changed and why

1. **Timing layer (`server/src/timing.ts`)** — `AsyncLocalStorage` spans around
   Hindsight, Gemini, scenario timelines and incident runs. Jobs return
   `timing` and `firstDecisionMs`; `/api/incident` and `/api/incident/stream`
   return `timing`. This produced the waterfall above.
2. **Both scenario timelines run in parallel** (`server/src/engine.ts`) with
   ordered progress events. Wall time is now the slower (memory) timeline, not
   the sum of both.
3. **Stateless timeline deduplication** — without memory, incidents with the
   same `service|signature|version` always get the same decision. The stateless
   timeline computes each unique incident once and reuses the decision with
   bounded concurrency (`STATELESS_CONCURRENCY`, default 4). On migration this
   cut 20 model calls to 11 and finished that timeline in ~21 s instead of
   running alongside the full two minutes.
4. **No caching of authorization, approvals, mutable incident state or guard
   verdicts.** Only the stateless benchmark baseline (a pure function of the
   public catalog, with no memory and no security decision) is deduplicated
   inside one scenario run.
5. **Progress carries the decision** (`decision {action, source, verdict, ok,
   repeatedMistake}`), so the tour shows a useful outcome while the scenario
   continues.
6. **Watch Story preloading on intent** — hovering/focusing Start or clicking
   it starts the first scenario job; starting the story starts the second in
   parallel. Merely opening the tour makes no live call (recorded mode makes
   zero live calls).
7. **Recorded walkthrough** — real live responses captured by
   `scripts/capture-tour.mjs` into `docs/experiments/tour-recording-2026-12-30.json`
   and served by `GET /api/tour/recording`. The UI labels every recorded step
   and makes no live API calls; a live failure never falls back to it.
8. **Live red-team defect fixed** — on `4b3a0e9` live `/api/redteam` returned
   `attackDeflected: false` with `defended.reason: "Memory is unavailable..."`.
   Root cause: `runRedTeam` passed an empty `symptom`, and live Hindsight
   rejects an empty recall query, so the baseline failed closed to `escalate`.
   `decide` now falls back to the catalog symptom/id and `runRedTeam` passes
   the signature symptom. Live on `27160a3`: baseline `raise_pool_size`
   (`source: memory`, resolved), defended identical, poisoned note quarantined,
   guard attacks 3/3 deflected, `attackDeflected: true`.
9. **Rate limit at the execution boundary** — the write limiter is now called
   directly at the top of `POST /api/execute` in addition to the pre-auth
   `onRequest` hook (idempotent per request, counted once), resolving CodeQL
   alert #24 without suppression. Alert #24 is `fixed` on `main` since
   `2026-12-30T13:53:46Z`.

## Why the full scenario is still about two minutes

- 14–22 real Gemini calls per scenario, each 4–10 s on average and up to 39 s
  with a retry. Cumulative provider time is 90–128 s per run.
- The memory timeline has 20 incidents that must run in narrative order: each
  outcome is retained (20 awaited `hindsight.retain` calls, ~51 s total) before
  the next decision can recall it, and decisions without a proven fix call the
  model. Proven fixes already reuse memory with zero model calls, and banned
  actions skip the model; 8 of 20 migration incidents avoided the model in the
  measured runs.
- Hindsight recall, observations and list already run concurrently inside a
  decision (~1–3 s per incident combined).

Further reduction requires a product decision, not a code fix: shorten the
live narrative (fewer incidents), use a lower-latency model/provider, or run
the full 20-incident benchmark as a background experiment while the live tour
shows a smaller set of real incidents. None of these is done here; the current
behavior is fast to first decision, honest, resumable, and fully measured.

## Targets

| Operation | Target | Result |
| --- | --- | --- |
| Cached API reads | p95 < 300 ms | `/api/config` / `/api/health` warm reads measured in earlier cycle: 49 ms local p99; live start POST 197 ms |
| Database-backed requests | p95 < 500 ms | Embedded PostgreSQL suite passes; production DB offline — NOT VERIFIED live |
| Initial frontend navigation | < 2 s warm | tour visible in 0.77 s (live browser, warm instance) |
| Watch Story transition | < 500 ms when no external call needed | recorded-mode step change is immediate (no live call) |
| AI-dependent step | visible progress, measured latency, bounded retries | first decision visible in 4.0–16.0 s; progress frame at 0.14 s; 3 bounded retries on transient failures |
| Complete recorded walkthrough | finishes without manual intervention | 5/5 steps, labelled recorded, zero step-endpoint calls (e2e + manual browser check) |
| Complete live walkthrough | no silent skipping; resumable on failure | verified by e2e (failure/retry, reload resume) and deployed live browser inspection; full run 116.9–146.9 s |

## Manual browser inspection

Chromium (Playwright) inspected the deployed tour at 1440×900 and the built app
at 390×844, with reduced motion and a delayed API request to simulate a slow
network. Evidence screenshots are in `docs/screenshots/`:

- `tour-01-start-desktop.png` — live/recorded choice and five-step overview.
- `tour-02-live-progress-desktop.png` — deployed live run: progress 1/20, latest decision, first-decision time.
- `tour-03-live-result-desktop.png` — deployed live result: 17/20 vs 18/20, repeats 1 → 0.
- `tour-02-recorded-desktop.png` — recorded mode banner (captured 2026-12-30, commit `27160a3`, model, memory mode) and `Recorded` pill.
- `tour-03-recorded-redteam-desktop.png` — recorded red-team step: "Note refused", guarded fix vs gullible action, guard 3/3 deflected.
- `tour-04-recorded-proof-desktop.png` — recorded proof step.
- `tour-05-mobile-start.png`, `tour-06-mobile-live-result.png`, `tour-07-mobile-loading-slow-network.png` — 390×844 start, result and loading states. No horizontal overflow (scrollWidth − innerWidth = 0). A footer overflow found during this inspection (Start button clipped at 390 px) was fixed by making the control group wrap and hiding Back on the start screen; retested at 390 px (button right edge 374 of 390).

Console errors on the deployed run were limited to `GET /api/tour/recording` returning 404 before the recording fixture is deployed; no page errors.

## Follow-up measurements — live `737da6b` (2026-12-30, cloud browser + live API)

Re-verified after the docs merge, with no code change deployed yet:

- **Live migration scenario job** (`scripts/scenario-timing.mjs migration`): start POST 322 ms, first progress frame 5.8 s, `firstDecisionMs` 5.6 s, 40 progress events, wall time **93.4 s**, 0 errors, no repeated mistakes (stateless 18/20, Relapse 19/20). Operations: 20 Gemini calls / 49.3 s, 20 awaited `hindsight.retain` / 49.7 s, 40 `hindsight.recall` / 28.1 s.
- **Recorded walkthrough in the live browser**: 3/3 runs completed all five steps, zero calls to live step endpoints, recorded banner present every step. First recorded result rendered in 1.13–1.14 s from navigation (cloud-browser round trip included); each Next click changed the step in ~0.96–0.99 s as measured through the remote browser (includes Playwright click round trip, not app logic).
- **Full live Watch Story in the live browser**: completed all five steps (migration → onboarding → red-team → reflect → proof) with no error card and no skipped step. The first useful progress/decision appears within seconds and the Next control is enabled only after a step has finished.
- **Defect found and fixed in PR #43** (now deployed in `5006f47`): the Reflect and Live proof steps queried the empty visitor base bank instead of the suffixed bank the scenario run wrote to, so the final steps showed "no recorded information" and zero retained units after a successful story. A fresh DB boot failure also left PostgreSQL offline for the process lifetime. Both fixes are live. Live Watch Story was rechecked on `5006f47`: 5/5 steps with `Hindsight (live)` at Live proof; one 404 for an expired scenario job after reload, then a new job finished. PostgreSQL now reports `database.errorCode: "schema"` instead of a generic connection failure.

## Learning-loop live check — `737da6b` (2026-12-30)

- Fresh visitor cookie; `POST /api/demo/fresh` 200, then two `POST /api/incident`
  calls for `checkout-api` / `db-pool-exhaustion` / `v1`: 6.09 s and 13.58 s.
  Both chose `kill_long_transactions` and resolved, so that path did not create
  a failed outcome to learn from.
- Failed-remediation loop: `POST /api/outcome` (failed `kill_long_transactions`,
  nonprod) 200; `POST /api/guard` returned `verdict: block` with
  `verified` evidence from Hindsight (`mem_00001`, `hindsight_1`) and reason
  `"kill_long_transactions" is verified to fail on checkout-api v1 (1 recorded
  failure)`; the next `POST /api/incident` chose `raise_pool_size`,
  `banned: ["kill_long_transactions"]`, and the trace showed 2 exact durable
  outcomes + 2 semantic matches loaded before the model decided.
- Cold start (Render spin-down) was not measured in this cycle: the instance
  stayed warm and no controlled sleep/wake probe was available.

## Remaining production blockers

1. **PostgreSQL in production is not initialized** — `/api/ready` 503, `/api/config` `database.online: false`, `database.errorCode: "schema"` (configured and enabled: true). PostgreSQL is reachable, but `schema_migrations` is missing; run `npm run migrate` with a migration-role connection. No `DATABASE_MIGRATION_URL` is available in this workspace. Migrations 001–006, runtime role permissions, restart durability, incident history, approvals, timelines, audit and idempotency are verified only against the embedded PostgreSQL server (`npm run test:postgres:embedded`, 17/17) and CI `postgres-schema`.
2. **Production durability is therefore unverified** — live Hindsight memory works, but restart recovery and approval/audit durability in production remain BLOCKED on the same database access.
3. **Full-scenario latency target (30 s illustrative) is not met** — measured ~2 minutes, dominated by sequential live model calls; see above.

## Known limitations

- Public scenario limit is 5 jobs per 10 minutes per client; one live story start uses two jobs, so a visitor can start the live story twice per 10 minutes. The recorded walkthrough makes no scenario job calls.
- Rate-limit counters are process-local (single instance) and reset on restart.
- Live model latency is variable (4–16 s to first decision in measured runs); the UI shows elapsed time and a real progress state while calls run.
- The recorded walkthrough is a replay of real captured responses, not a live run; it is labelled on every step.
- The red-team and benchmark scenarios exercise simulated incidents; remediation remains explicitly simulated (`simulated: true`) and no infrastructure is changed.
