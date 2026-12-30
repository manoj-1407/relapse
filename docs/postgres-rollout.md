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

The schema and runtime repository are implemented. Production activation needs `DATABASE_URL` (restricted runtime login) and migrations applied with `DATABASE_MIGRATION_URL`. The application enables the database automatically once `DATABASE_URL` is present. CI validates SQL execution, RLS behavior, outcome persistence and per-visitor session restoration against ephemeral PostgreSQL instances. A successful CI run does not prove connectivity to the configured Neon database. The current application now has a single-operator login gate for private controls, but the database still maps to a fixed demo workspace/user. The login is not a per-user identity or tenant-membership implementation. The outbox currently records transactional events but has no delivery worker; workflow, approval and integration tables are schema foundations, not complete runtime features.


## Runtime persistence implementation

The server uses PostgreSQL as the exact outcome store and the interactive-session store while Hindsight remains the semantic memory layer. On first activation, it imports the existing Hindsight outcome history into PostgreSQL idempotently before serving requests; the import is capped at 10,000 records and fails startup rather than switching to an incomplete history. Runtime database access is enabled whenever `DATABASE_URL` is set and `RELAPSE_OFFLINE` is not forced, unless it is explicitly disabled with `RELAPSE_DB_ENABLED=0`. This removes the old "configured but disabled" state. If the schema, roles or connection are wrong, startup logs the reason and degrades gracefully instead of crashing; `/api/config` reports `configured`, `enabled`, `online` and a `reason`.

Interactive sessions are stored in `interactive_sessions` with one row per `(workspace_id, session_key)`. The operator session uses `public-demo`; each public-demo visitor uses `visitor:<cookie id>` and shares the root pool. Same-visitor writes are serialized so concurrent submissions get unique indices and do not overwrite each other.

Migration `005_durable_approvals.sql` extends the `approvals` table into the single durable escalation store used by Agent Guard. Rows are scoped by `scope_key` (`operator` or `visitor:<cookie id>`), deduplicated while pending by a partial unique index, expire after 24 hours, and record approval, denial, revocation and single-use consumption (`consumed_at`, `execution_id`). Guard evaluations, approval decisions and simulated executions are written to the append-only `audit_events` table. `GET /api/incidents`, `GET /api/incidents/:id` and `GET /api/audit` expose durable incident history, timelines and audit records to the authenticated operator.

### Rollback

Each migration is additive and tracked in `schema_migrations`. A `migrations/rollback/` script reverses migration 005 (drops the guard-escalation columns and removes its `schema_migrations` row) and is verified by a PostgreSQL test that rolls back, checks the old shape, then re-applies migrations. Run it as the migration owner in a transaction before redeploying the previous application version.

The application uses a bounded connection pool and wraps tenant-owned reads and writes in transactions that set `app.workspace_id` and `app.user_id` with transaction-local settings. Verified demo outcomes are written transactionally to incidents, decisions, outcomes, incident events, audit events and the outbox. Exact outcome history is read from PostgreSQL before the agent chooses an action; Hindsight remains responsible for semantic recall and postmortem notes.

The migration runner provisions a non-login `relapse_app` group role with restricted table grants. Create a separate login role for the server and grant the group role to it. The runtime login must not be a superuser, table owner, or `BYPASSRLS` role. Every tenant transaction explicitly executes `SET LOCAL ROLE relapse_app` before setting tenant context. The migration connection must be permitted to create/grant roles. Apply migrations with a dedicated migration-role connection:

```sh
DATABASE_MIGRATION_URL=postgres://... npm run migrate
```

For controlled startup migrations, set `DATABASE_MIGRATION_URL` and `RELAPSE_DB_MIGRATE=1`. Setting `DATABASE_URL` enables PostgreSQL automatically; set `RELAPSE_DB_ENABLED=0` only to force it off. `DATABASE_URL` must use the restricted runtime login; `DATABASE_MIGRATION_URL` must use the migration owner. Create the runtime login and grant membership after applying migrations:

```sql
CREATE ROLE relapse_runtime LOGIN NOINHERIT PASSWORD 'use-a-generated-secret';
GRANT relapse_app TO relapse_runtime;
GRANT CONNECT ON DATABASE your_database TO relapse_runtime;
```

Use the runtime login in `DATABASE_URL` and the migration owner in `DATABASE_MIGRATION_URL`. Never use the migration owner or a superuser as the long-lived application role. The current demo workspace is a single shared demonstration tenant; the operator login does not implement per-user identity mapping or multi-tenant SaaS access control.

## Verified locally without external credentials

`npm run test:postgres:embedded` (`scripts/pg-test.mjs`) starts an ephemeral embedded PostgreSQL server, applies migrations as the owner, creates the restricted runtime login, and runs `server/test/database.test.ts` plus `server/test/db-api.test.ts` against it. This is a real PostgreSQL server, not a mock. It verifies migration idempotency, migration 005 rollback and re-apply, role restrictions, RLS-scoped reads, outcome persistence, per-visitor session restoration in a new pool, durable approvals (dedupe, concurrent decide, expiry, revocation), single-use execution authorization and audit/history queries. The skipped count in a plain `npm test` run is expected when `TEST_DATABASE_URL` is not set; CI and the embedded script run them for real.
