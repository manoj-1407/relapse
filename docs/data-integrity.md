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

## Known durability gaps

Hindsight is the semantic memory system, not a transactional operational database. The following state is still process-local:

- Interactive session history and metrics
- The in-process exact ledger mirror
- The API rate-limit counters
- The human approval queue (pending approvals expire after 24 hours)

A restart or multiple service instances can therefore reset or diverge those values. Session history relies on the `relapse_visitor` cookie routing requests to the same in-process sandbox; without sticky sessions across multiple instances, the same visitor cookie may land on a different instance and see an empty sandbox. Hindsight memory (the actual decision evidence) IS shared and durable across instances.

## Production data foundation

Before supporting multiple customers or multiple application instances, add PostgreSQL as the transactional source of truth for users, workspaces, incidents, decisions, verified outcomes, approvals, idempotency records, and audit events. Keep Hindsight for semantic retrieval and reflection. Do not treat a successful Hindsight retain as a substitute for a committed PostgreSQL transaction.
