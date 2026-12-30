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

## Durable approvals, audit and incident history (PostgreSQL)

When PostgreSQL is online, Agent Guard escalations are no longer process-local:

- Migration `005_durable_approvals.sql` extends `approvals` (scope key, expiry, decision, revocation and single-use consumption columns, plus a partial unique index that keeps at most one pending approval per subject/version/signature/action/scope).
- Guard escalations are enqueued idempotently: a concurrent or repeated escalation returns the existing pending approval instead of creating a duplicate.
- Decide (approve/deny) is a conditional transition, so concurrent operators cannot both decide differently; a decision on an expired approval marks it `expired` and returns 409.
- `POST /api/approvals/revoke` revokes a pending or approved, unconsumed approval. Revoked, expired and already consumed approvals cannot be executed.
- `POST /api/execute` consumes an approved approval exactly once and only when subject, version, signature and action match. Relapse never runs real remediation; the response is a simulated plan or a dry-run command. If consuming or recording the execution fails, the request fails closed and no execution is reported.
- `GET /api/incidents` and `GET /api/incidents/:id` return durable incidents, decisions, outcomes, event timelines, approvals and audit records. `GET /api/audit` returns the append-only audit log. These routes are operator-only; public-demo visitors receive 403.
- Guard evaluations from `/api/guard`, approval decisions, revocations and simulated executions append audit events in the same transaction as the state change.
- `/api/outcome` writes the guard outcome to PostgreSQL before touching memory; if that durable write fails, the endpoint returns 503 instead of reporting a false success.

Approvals, audit and incident history are scoped by `scope_key` (`operator` or `visitor:<cookie id>`), so one visitor cannot list, decide, revoke or consume another visitor's approvals.

## Known durability gaps

When PostgreSQL is not online, the following state is process-local:

- Interactive session history and metrics (including per-visitor sandboxes)
- The in-process exact ledger mirror
- The API rate-limit counters
- The human approval queue (pending approvals expire after 24 hours)

Without PostgreSQL, a restart or a second service instance resets session history, approvals and audit records, and a visitor cookie that lands on another instance sees an empty sandbox. With PostgreSQL online, session history, decisions, outcomes, approvals, audit events and incident timelines share the same database while Hindsight stays the semantic memory layer. Rate-limit counters always remain in-process; the production deployment runs one instance, so no shared store is needed. With `TRUST_PROXY=1`, the per-client limits use the validated `X-Forwarded-For` chain. Production was verified on 2026-12-30: Render passes `<client-supplied...>, <client IP>, <Cloudflare edge IP>, <Render internal 10.x IP>`. Validation is fail-closed: (1) the directly connected socket peer must be a private or loopback address (the local Render proxy), so a direct public connection cannot supply a trusted chain; (2) trailing Render internal hops are skipped; (3) the next hop must be a published Cloudflare edge range, and exactly one edge hop is skipped; (4) the entry before the edge hop must be a public non-Cloudflare address and becomes the client key. If any condition fails, the chain is treated as malformed and the limiter uses the shared socket address instead (plus the global limit). Client-supplied entries to the left are never used. A global per-endpoint limit (300 writes per minute, 60 login attempts per 15 minutes) does not depend on the client identity at all. The durable approval, audit and history paths have been verified against a real ephemeral PostgreSQL server (`npm run test:postgres:embedded`), not yet against the production database.

## Production data foundation

PostgreSQL is the transactional source of truth for incidents, decisions, verified outcomes and interactive sessions. Keep Hindsight for semantic retrieval and reflection. Do not treat a successful Hindsight retain as a substitute for a committed PostgreSQL transaction. The production deployment still needs `DATABASE_URL` (restricted runtime role) and migrations applied with `DATABASE_MIGRATION_URL`; until then `/api/config` reports `enabled: false` or `online: false` with a reason.
