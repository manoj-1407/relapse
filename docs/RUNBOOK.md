# Runbook

Operational guide for the Relapse demo. Read Plan A first; keep Plans B and C ready as fallbacks if the network, the live keys, or the room misbehaves.

Live application: https://relapse-k19v.onrender.com

## Keep the live service warm

Render's free web service sleeps after ~15 minutes idle, and the first request after sleep takes 30–60 seconds to boot — long enough to look broken in front of a judge. Keep it warm with an external monitor that pings the liveness route on a short interval:

- **UptimeRobot** (free): add an HTTP monitor for `https://relapse-k19v.onrender.com/api/health`, interval **5 minutes**, expecting `200` and the body `{"ok":true,...}`.
- **cron-job.org** (free): same URL, every 5 minutes.

`/api/health` is a liveness read — it does not touch Hindsight or the model, so pinging it does not consume memory writes, model tokens, or the public demo rate limit. Verify warm boot before you present: open the URL yourself once, and confirm `GET /api/config` returns within a couple of seconds and reports `"memoryMode":"hindsight"` (see "Confirm the live wiring" below).

## Plan A — the live site (default)

Use the deployed service; it is the only plan that proves the real Hindsight + model path end to end.

1. **Warm it.** Open https://relapse-k19v.onrender.com and wait for the landing page. If it takes more than ~10 seconds the instance was asleep and is now awake; reload once.
2. **Confirm the live wiring.** Open `/api/config`. Expected:
   - `"memoryMode":"hindsight"` and `"memoryOnline":true` — Hindsight keys are set.
   - `"llmOnline":true` and `"model"` naming a real model — the model key is set.
   - `"offline":false`, `"readonly":false`.
   If `memoryMode` is `"offline"`, the Hindsight key is missing on Render — fall back to Plan B or C, or label the run as the offline mirror.
3. **Open the front door.** Go to `/console?tour=1` for the guided 90-second story (five steps, each a real API call), or open the console directly and run **The v2 migration** scenario. Follow `docs/DEMO_GUIDE.md` for the spoken script.
4. **Leave it running** between now and the pitch so it never sleeps.

### Confirm the live wiring with one command

```sh
curl -s https://relapse-k19v.onrender.com/api/config
```

## Plan B — a local laptop on a hotspot

Use when the venue Wi-Fi is unreliable but the laptop has a working uplink (phone hotspot is fine). The app still talks to the real Hindsight and model APIs; only the hosting moves off Render.

1. Clone the repo and install: `npm ci`.
2. Create a `.env` at the repo root with the same keys Render has:

   ```sh
   HINDSIGHT_API_KEY=...
   LLM_API_KEY=...
   RELAPSE_PUBLIC_DEMO=1
   ```

   (`RELAPSE_ADMIN_*` is only needed if you want the operator console behind login. With `RELAPSE_PUBLIC_DEMO=1` judges can use the sandboxed demo without signing in.)
3. Build and start: `npm run build && npm start`.
4. Open `http://localhost:8787` on the laptop. Confirm `/api/config` reports `"memoryMode":"hindsight"` and `"llmOnline":true`.
5. If the hotspot is slow, the model leg is protected: requests queue behind the concurrency gate and, if the model fails repeatedly, the circuit breaker opens and the decision path falls back to the deterministic choice (labelled `source: "fallback"` in the console). The demo stays usable — it just shows the fallback label instead of a model-chosen action.

Do **not** pre-record until you have tried Plan A or B live; see Plan C only if both fail in the room.

## Plan C — the recorded video (desktop + phone)

The guaranteed fallback. Record once from a live-capable machine (Plan A or B), then present from the recording.

1. Record the screen at 1080p with the browser zoomed so text is large (see the checklist in `docs/DEMO_GUIDE.md`).
2. Follow the Plan A script: landing page → console → **The v2 migration** → one banned action, one proven/stale action, the Hindsight memory view.
3. Keep a second device (phone) with the recording saved and the live URL open, so you can switch if the laptop fails.
4. Never describe a simulated remediation as a change to real infrastructure.

## Degraded states and how they are labelled

Every non-ideal state must be visible, never a blank error. If you see a label, the UI is telling the truth — narrate it instead of hiding it.

| Situation | What the UI/logs show | What to say or do |
| --- | --- | --- |
| No Hindsight key | `memoryMode: "offline"`; console memory badge shows the offline mirror; the proof panel and live badge are absent | Label the run as the deterministic offline mirror. Do not claim live Hindsight. |
| No model key, or `RELAPSE_OFFLINE=1` | `llmOnline:false`; decisions are the deterministic offline choice | "The decision path is running its deterministic fallback." |
| Model slow / many judges at once | SSE emits a `queued` stage: "Queued behind N other decisions"; `/api/metrics` shows `relapse_llm_queue_depth` | "Requests queue rather than fail; nothing is dropped." |
| Model failing repeatedly | Circuit breaker opens (`relapse_llm_circuit_open 1`); decisions fall back and are labelled `source: "fallback"` | "The breaker tripped; the agent degraded to its known-good choice instead of erroring." |
| Too many clicks from one visitor | `429` with a `retry-after` header | Wait and retry, or use **Start fresh**. The limits protect the demo for the next judge too. |

## Limits and kill switches

- **Public demo** is enabled with `RELAPSE_PUBLIC_DEMO=1`. Each visitor gets an isolated, sandboxed memory bank keyed to a `relapse_visitor` cookie; visitors never see each other's data and never touch the operator session.
- **Start fresh** (`POST /api/demo/fresh`) drops the caller's sandbox so the next request rebuilds against a clean bank. Only ever affects the caller.
- **Read-only kill switch:** set `RELAPSE_READONLY=1` to make every mutating `/api/*` route return `503 {"error":"Relapse is in read-only mode."}` while reads continue. Use this if you need to freeze state mid-demo without taking the site down. `/api/config` then reports `"readonly":true`.
- **Rate limits (per client IP):** 30 writes/minute generally; scenario runs 5 per 10 minutes (40 globally); public demo runs 6 per 10 minutes (60 globally). All shed as `429` with `retry-after`. Set `RELAPSE_BENCHMARK=1` to lift the per-IP limits for a load test only.
- **Model concurrency gate:** `RELAPSE_LLM_CONCURRENCY` (default 4) caps simultaneous model calls; `RELAPSE_LLM_FAILURES` (default 3) consecutive failures trip the breaker; `RELAPSE_LLM_COOLDOWN_MS` (default 30000) is how long it stays open.
- **Sandbox memory:** at most 300 live visitor sandboxes, each expiring after 30 minutes idle (LRU eviction).

## Pre-pitch checklist

- [ ] Live URL opens in a few seconds (warm) and `/api/config` shows `memoryMode: "hindsight"` and `llmOnline: true`.
- [ ] `RELAPSE_PUBLIC_DEMO=1` on Render so judges can use it without a login.
- [ ] `/console?tour=1` completes all five steps without a red error.
- [ ] Health monitor pinging `/api/health` every 5 minutes.
- [ ] `docs/DEMO_GUIDE.md` script open on a second screen.
- [ ] Phone ready with the live URL; screen recording saved as the Plan C fallback.

## Metrics quick reference

`GET /api/metrics` (Prometheus text) includes `relapse_llm_inflight`, `relapse_llm_queue_depth`, `relapse_llm_circuit_open`, `relapse_llm_circuit_rejected`, and `relapse_readonly`, plus HTTP status counters. Useful to confirm the gate is working during a crowded demo.

## Production release sequence (PostgreSQL activation)

The live Render service runs commit `5006f47`. PostgreSQL is
`configured: true, enabled: true, online: false` with `errorCode: "schema"`:
the runtime reaches PostgreSQL, but `schema_migrations` is missing. Apply
migrations with the migration-role connection using the steps below, then
confirm `/api/ready` returns 200.

1. **Provision the database and roles** exactly as described in
   `docs/postgres-rollout.md` (migration owner, `relapse_app` grant, restricted
   runtime login). Keep both URLs in the dashboard or project secrets only.
2. **Apply migrations** with the owner connection:
   `DATABASE_MIGRATION_URL=... npm run migrate`
   This applies `001`–`006` (006 adds the history/timeline indexes). Confirm
   with `SELECT version, name FROM schema_migrations ORDER BY version;` —
   expect versions 1 through 6.
3. **Set Render secrets**: `DATABASE_URL` (restricted runtime login, role
   `relapse_app` grant) and `DATABASE_MIGRATION_URL` (for future controlled
   migrations; not needed at runtime). Do not set `RELAPSE_DB_ENABLED=0`.
4. **Merge and deploy** the verified branch. Confirm the deployed commit with
   `GET /api/version`.
5. **Verify**: `GET /api/ready` returns 200; `GET /api/config` shows
   `database.configured`, `enabled` and `online` all true. If initialization
   fails, startup logs the reason and `/api/config` shows `online: false` with
   an error; fix the role/schema rather than forcing the flag.
6. **Restart persistence check**: with one visitor cookie, submit two
   incidents, read `/api/session` (expect 2 results), redeploy or restart, then
   read `/api/session` again with the same cookie (expect the same 2 results).
   As the operator, check `GET /api/incidents`, `GET /api/incidents/:id`,
   `GET /api/approvals`, `GET /api/audit`, and one approve → execute → repeat
   execute (second call must return 409).
7. **Rollback**: if a migration must be reverted, run the matching file in
   `server/migrations/rollback/` as the migration owner, then redeploy the
   previous commit. Migration 006 rollback only drops two indexes; migration
   005 rollback reverses the durable approvals columns (see
   `docs/postgres-rollout.md`).
