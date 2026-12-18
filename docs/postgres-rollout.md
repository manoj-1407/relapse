# PostgreSQL rollout

The core schema is defined in \`server/migrations/001_core.sql\`. It is not automatically applied by the application yet.

## What the schema covers

- Users, workspaces and memberships
- Incidents and incident event timelines
- Agent decisions and verified remediation outcomes
- Human approvals
- Workflow definitions and workflow runs
- Integration connection metadata
- Durable idempotency records
- Append-only audit events
- Transactional outbox events for reliable integration delivery

Tenant-owned tables use PostgreSQL row-level security. The application must set both request context values inside every database transaction:

\`\`\`sql
BEGIN;
SET LOCAL app.workspace_id = 'workspace-uuid';
SET LOCAL app.user_id = 'authenticated-user-uuid';
SELECT * FROM incidents;
COMMIT;
\`\`\`

The server must authenticate the user and verify active workspace membership before setting either value. It must also enforce role permissions for operations such as managing members, changing integrations, approving remediation and editing workflows. RLS is a tenant-isolation backstop; it does not replace authentication or authorization.

## Required rollout sequence

1. Provision a managed PostgreSQL instance and keep its connection string in the hosting provider's secret environment settings.
2. Add a PostgreSQL driver and migration runner to the server workspace.
3. CI validates the migration against a clean PostgreSQL instance; then run it against a staging database before application rollout.
4. Add integration tests for RLS, composite tenant foreign keys, idempotency conflicts, transaction rollback and outbox claiming.
5. Implement authentication and workspace membership checks before exposing tenant-scoped routes.
6. Dual-write or backfill existing incident outcomes before switching policy reads to PostgreSQL.
7. Enable PostgreSQL-backed sessions, decisions, outcomes and audit events.
8. Keep Hindsight for semantic recall and reflection; PostgreSQL remains the transactional source of truth.

## Operational requirements

- Use a dedicated application database role that is not a superuser and does not own the tables.
- Require TLS for managed database connections.
- Use parameterised queries only.
- Use transactions for every mutation that changes incident state, decisions, outcomes, approvals or audit events.
- Use \`SET LOCAL\`, not connection-global tenant settings, so pooled connections cannot leak workspace context between requests.
- Never store provider API keys or OAuth refresh tokens in the \`settings\` JSON field. Store a secret-manager reference in \`credential_ref\`.
- Keep audit events append-only at the application and database permission layers.
- Use a separate migration role; do not run schema migrations with the normal application role.

## Current status

The schema and runtime repository are implemented, but production activation remains an explicit deployment step. CI validates SQL execution, RLS behavior, outcome persistence and session restoration against ephemeral PostgreSQL instances. A successful CI run does not prove connectivity to the configured Neon database. The demo remains a single shared tenant without end-user authentication.


## Runtime persistence implementation

The server can use PostgreSQL as the exact outcome store while Hindsight remains the semantic memory layer. Runtime database access is disabled by default and requires `RELAPSE_DB_ENABLED=1`, `DATABASE_URL`, and `RELAPSE_OFFLINE` unset.

The application uses a bounded connection pool and wraps tenant-owned reads and writes in transactions that set `app.workspace_id` and `app.user_id` with transaction-local settings. Verified demo outcomes are written transactionally to incidents, decisions, outcomes, incident events, audit events and the outbox. Exact outcome history is read from PostgreSQL before the agent chooses an action; Hindsight remains responsible for semantic recall and postmortem notes.

Create two database roles before rollout. `relapse_migrator` must own the schema objects and have migration DDL privileges. `relapse_app` must not own tables, be a member of `relapse_migrator`, or have `BYPASSRLS`; grant it only the required DML and sequence privileges. Configure a separate connection string for each role.

Apply migrations with the dedicated migration-role connection:

```sh
DATABASE_MIGRATION_URL=postgres://relapse_migrator:... npm run migrate
```

For controlled startup migrations, set `DATABASE_MIGRATION_URL` and `RELAPSE_DB_MIGRATE=1`; this is not enabled by default. Set `RELAPSE_DB_ENABLED=1` only after migrations are applied and the runtime role is validated. The runtime connection remains `DATABASE_URL`. The current demo workspace is a single shared tenant without end-user authentication. It is not a secure multi-tenant SaaS deployment, and the public simulation outcomes are synthetic rather than independently verified production incidents.
