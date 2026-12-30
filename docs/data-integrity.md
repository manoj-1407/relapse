# Data integrity and durability

## Current sources of truth

- Hindsight stores retained incident outcomes and postmortem notes across application restarts.
- The in-process ledger is a fast mirror for the current process. It is not durable and is never the only source used for an outcome decision.
- Before a memory-backed decision, Relapse loads retained outcome memories for the incident signature from Hindsight using exact tags and paginated reads. The policy judge then combines those records with the local ledger.
- If Hindsight recall or the durable outcome read fails, the agent fails closed and escalates instead of deciding without its history.
- Outcome retention completes before the in-process ledger is updated, preventing a failed remote write from appearing as a locally recorded success.

## Verified live behavior (2026-12-29)

The following behavior was confirmed with actual production API calls:

- **Memory changes decisions**: After recording `restart_pods` as `failed` via `POST /api/outcome`, the subsequent `POST /api/incident` for the same service/signature/version retrieved 4 durable Hindsight outcomes (exact + semantic), placed `restart_pods` in the `banned` set, and chose `raise_fd_limit` instead. `memoryContext.memoryChanged=true`, `source="model"`, `tokens=222`.
- **Memory persists within a visitor session**: `GET /api/session` with the same `relapse_visitor` cookie returned the previous incidents with correct metrics.
- **Visitor sandbox isolation**: Without a cookie, recall returns 0 outcomes. Each visitor gets an isolated Hindsight bank (`relapse-{bankId}-sbx-{visitor}-0`). This is correct isolation for the demo, not a bug.
- **Production Guard escalation**: `POST /api/guard` with `env: "prod"` and `neverAutoRunInProd` policy correctly returns `verdict: "escalate"` with `policy.rule: "neverAutoRunInProd"` even when no prior failures exist.

## Bounded read safety

The current policy read supports up to 10,000 outcome memories for one signature. If the result reaches that safety boundary, the agent refuses to decide from a potentially incomplete history. This is a deliberate safety limit, not an unlimited data-retention guarantee.

## Interactive session persistence (PostgreSQL)

When PostgreSQL is online (`database.ready`), every context persists its interactive session through `Context.persistSession()` and restores it through `Context.restoreSession()`:

- The operator session uses `session_key = 'public-demo'`.
- Each public-demo visitor sandbox uses `session_key = 'visitor:<relapse_visitor cookie id>'` and shares the root database pool. Two visitors never read each other's rows (row-level security plus the per-visitor key).
- A sandbox loads its persisted history before its first request is handled. Concurrent first requests for the same visitor await the same restore, so none can run against an empty session.
- Same-visitor session mutations (incident, streamed incident, ingest, reset) are serialized with `Context.runExclusive()`. Concurrent submissions get unique, ordered indices and cannot overwrite each other's snapshot.
- Each recorded incident appends one `IncidentResult`, increments `metrics.incidents`, and stores the last 500 results plus cumulative metrics. There is no implicit deduplication: two successful submissions produce two records.
- `POST /api/demo/fresh` clears that visitor's persisted row, so "start fresh" also survives a restart.
- A persistence error is logged and does not fail a completed decision; the in-process session keeps accumulating.

This state survives a backend restart, a new application process and a redeploy in the same database, provided the same `relapse_visitor` cookie is sent and the new instance can reach the same database.

## Known durability gaps

When PostgreSQL is not online, the following state is process-local:

- Interactive session history and metrics (including per-visitor sandboxes)
- The in-process exact ledger mirror
- The API rate-limit counters
- The human approval queue (pending approvals expire after 24 hours)

Without PostgreSQL, a restart or a second service instance resets session history, and a visitor cookie that lands on another instance sees an empty sandbox. With PostgreSQL online, session history, decisions and verified outcomes share the same database while Hindsight stays the semantic memory layer. Approvals and rate-limit counters remain in-process even when PostgreSQL is online.

## Production data foundation

PostgreSQL is the transactional source of truth for incidents, decisions, verified outcomes and interactive sessions. Keep Hindsight for semantic retrieval and reflection. Do not treat a successful Hindsight retain as a substitute for a committed PostgreSQL transaction. The production deployment still needs `DATABASE_URL` (restricted runtime role) and migrations applied with `DATABASE_MIGRATION_URL`; until then `/api/config` reports `enabled: false` or `online: false` with a reason.
