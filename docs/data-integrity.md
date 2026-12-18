# Data integrity and durability

## Current sources of truth

- Hindsight stores retained incident outcomes and postmortem notes across application restarts.
- The in-process ledger is a fast mirror for the current process. It is not durable and is never the only source used for an outcome decision.
- Before a memory-backed decision, Relapse loads retained outcome memories for the incident signature from Hindsight using exact tags and paginated reads. The policy judge then combines those records with the local ledger.
- If Hindsight recall or the durable outcome read fails, the agent fails closed and escalates instead of deciding without its history.
- Outcome retention completes before the in-process ledger is updated, preventing a failed remote write from appearing as a locally recorded success.

## Bounded read safety

The current policy read supports up to 10,000 outcome memories for one signature. If the result reaches that safety boundary, the agent refuses to decide from a potentially incomplete history. This is a deliberate safety limit, not an unlimited data-retention guarantee.

## Known durability gaps

Hindsight is the semantic memory system, not a transactional operational database. The following state is still process-local:

- Interactive session history and metrics
- The in-process exact ledger mirror
- The API rate-limit counters

A restart or multiple service instances can therefore reset or diverge those values. The current application also does not yet provide multi-tenant authentication, workspace isolation, durable idempotency keys, or transactional audit events.

## Production data foundation

Before supporting multiple customers or multiple application instances, add PostgreSQL as the transactional source of truth for users, workspaces, incidents, decisions, verified outcomes, approvals, idempotency records, and audit events. Keep Hindsight for semantic retrieval and reflection. Do not treat a successful Hindsight retain as a substitute for a committed PostgreSQL transaction.
