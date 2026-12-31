import postgres, { type TransactionSql } from 'postgres';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Decision, GuardOutcome, Incident, IncidentResult, Metrics, Outcome, RecalledMemory } from './types.js';
import { SIGNATURE_BY_ID, SERVICE_BY_ID, VERSIONS, allowedActions } from './catalog.js';
import { APPROVAL_TTL_MS } from './approvals.js';
import type { ApprovalDecision, ApprovalEntry, DecideResult } from './approvals.js';

/**
 * Turn a PostgreSQL initialization error into a small, non-sensitive category
 * that is safe to expose on `/api/config`. The raw message stays in server
 * logs only, because it can contain hostnames, roles or connection details.
 */
export function classifyDatabaseError(message: string): string {
  const text = message.toLowerCase();
  if (/schema is not initialized|schema_migrations/.test(text)) return 'schema';
  if (/relapse_app role|must use a non-owner|non-superuser|assume the restricted/.test(text)) return 'role';
  if (/demo workspace is missing/.test(text)) return 'workspace';
  if (/password authentication|sasl|authentication failed|role .* does not exist/.test(text)) return 'authentication';
  if (/permission denied|insufficient privilege/.test(text)) return 'permission';
  if (/migration/.test(text)) return 'migration';
  if (/ssl|tls|certificate/.test(text)) return 'tls';
  if (/econnrefused|connection refused/.test(text)) return 'connection-refused';
  if (/etimedout|timeout|timed out/.test(text)) return 'timeout';
  if (/enotfound|eai_again|getaddrinfo|dns/.test(text)) return 'dns';
  if (/econnreset|connection terminated|connection closed/.test(text)) return 'connection-reset';
  return 'other';
}

export const DEMO_WORKSPACE_ID = '10000000-0000-4000-8000-000000000001';
export const DEMO_USER_ID = '00000000-0000-4000-8000-000000000001';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isoTimestamp(value: unknown): string {
  return value instanceof Date ? value.toISOString() : new Date(String(value)).toISOString();
}

function optionalIso(value: unknown): string | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  return isoTimestamp(value);
}

/** postgres.js may return jsonb as a raw string depending on the column type; normalise it. */
function parseJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value) as unknown; } catch { return value; }
}

/** Map an `approvals` row (migration 005 shape) to the API ApprovalEntry. */
function mapApproval(row: Record<string, unknown>): ApprovalEntry {
  return {
    id: String(row.id),
    requestId: String(row.request_id ?? ''),
    domain: row.domain as ApprovalEntry['domain'],
    subject: String(row.subject ?? ''),
    version: String(row.service_version ?? ''),
    signature: String(row.signature ?? ''),
    action: String(row.action ?? ''),
    env: (row.env ?? 'nonprod') as ApprovalEntry['env'],
    rule: (row.rule ?? 'memory') as ApprovalEntry['rule'],
    reason: String(row.reason ?? ''),
    at: isoTimestamp(row.created_at),
    status: row.status as ApprovalEntry['status'],
    ...(row.expires_at ? { expiresAt: isoTimestamp(row.expires_at) } : {}),
    ...(row.decided_by ? { decidedBy: String(row.decided_by) } : {}),
    ...(row.decided_at ? { decidedAt: isoTimestamp(row.decided_at) } : {}),
    ...(row.decision_reason ? { decisionReason: String(row.decision_reason) } : {}),
    ...(row.consumed_at ? { consumedAt: isoTimestamp(row.consumed_at) } : {}),
    ...(row.execution_id ? { executionId: String(row.execution_id) } : {}),
    ...(row.revoked_by ? { revokedBy: String(row.revoked_by) } : {}),
    ...(row.revoked_at ? { revokedAt: isoTimestamp(row.revoked_at) } : {}),
  };
}

type Client = ReturnType<typeof postgres>;

const migrationDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

function createClient(connectionString: string, max: number): Client {
  return postgres(connectionString, {
    max,
    idle_timeout: 20,
    connect_timeout: 10,
    max_lifetime: 1800,
    prepare: false,
    // Server-side caps so a slow query or lock wait cannot pin a pooled
    // connection indefinitely and starve the rest of the requests.
    connection: {
      statement_timeout: 15_000,
      lock_timeout: 5_000,
      application_name: 'relapse',
    },
  });
}

async function applyMigrations(client: Client): Promise<void> {
  await client.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(741923810)`;
    await tx`CREATE TABLE IF NOT EXISTS schema_migrations (
      version integer PRIMARY KEY,
      name text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`;
  });

  const files = (await readdir(migrationDirectory))
    .filter((name) => /^\d+_[a-z0-9_-]+\.sql$/i.test(name))
    .sort((a, b) => Number(a.match(/^\d+/)?.[0]) - Number(b.match(/^\d+/)?.[0]));

  for (const name of files) {
    const version = Number(name.match(/^\d+/)?.[0]);
    const source = await readFile(resolve(migrationDirectory, name), 'utf8');
    await client.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(741923810)`;
      const applied = await tx`SELECT name FROM schema_migrations WHERE version = ${version}`;
      if (applied.length) {
        if (applied[0]?.name !== name) throw new Error(`Migration version ${version} was already applied as a different file.`);
        return;
      }
      await tx`SELECT set_config('app.workspace_id', ${DEMO_WORKSPACE_ID}, true)`;
      await tx`SELECT set_config('app.user_id', ${DEMO_USER_ID}, true)`;
      await tx.unsafe(source);
      await tx`INSERT INTO schema_migrations (version, name) VALUES (${version}, ${name})`;
    });
  }
}

export class Database {
  private readonly client: Client;
  ready = false;
  error: string | null = null;

  constructor(connectionString: string) {
    this.client = createClient(connectionString, 10);
  }

  static async migrate(connectionString: string): Promise<void> {
    const client = createClient(connectionString, 1);
    try {
      await applyMigrations(client);
    } finally {
      await client.end({ timeout: 5 });
    }
  }

  async initialize(migrateOnStart: boolean, migrationUrl: string): Promise<void> {
    try {
      await this.client`SELECT 1`;
      if (migrateOnStart) {
        if (!migrationUrl) throw new Error('DATABASE_MIGRATION_URL is required when RELAPSE_DB_MIGRATE=1');
        await Database.migrate(migrationUrl);
      }

      const [schema] = await this.client`SELECT to_regclass('public.schema_migrations') AS name`;
      if (!schema?.name) throw new Error('PostgreSQL schema is not initialized. Run the migration command with a migration-role connection.');
      const [runtimeRole] = await this.client`
        SELECT r.rolsuper, r.rolbypassrls,
          EXISTS (
            SELECT 1
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public'
              AND c.relrowsecurity
              AND c.relowner = r.oid
          ) AS owns_rls_tables
        FROM pg_roles r
        WHERE r.rolname = current_user
      `;
      if (!runtimeRole || runtimeRole.rolsuper || runtimeRole.rolbypassrls || runtimeRole.owns_rls_tables) {
        throw new Error('DATABASE_URL must use a non-owner, non-superuser role without BYPASSRLS.');
      }
      const [appRole] = await this.client`
        SELECT rolcanlogin, rolsuper, rolbypassrls
        FROM pg_roles
        WHERE rolname = 'relapse_app'
      `;
      if (!appRole || appRole.rolcanlogin || appRole.rolsuper || appRole.rolbypassrls) {
        throw new Error('The relapse_app role must exist, be NOLOGIN, and have NOBYPASSRLS.');
      }
      const [tenant] = await this.withTenant((tx) => tx`
        SELECT w.id
        FROM workspaces w
        JOIN workspace_memberships m ON m.workspace_id = w.id
        WHERE w.id = ${DEMO_WORKSPACE_ID}
          AND m.user_id = ${DEMO_USER_ID}
          AND m.status = 'active'
        LIMIT 1
      `);
      if (!tenant) throw new Error('Relapse demo workspace is missing. Apply all database migrations.');
      this.ready = true;
      this.error = null;
    } catch (error) {
      this.ready = false;
      this.error = error instanceof Error ? error.message : String(error);
      throw error;
    }
  }

  async ping(): Promise<boolean> {
    if (!this.ready) return false;
    try {
      await this.client`SELECT 1`;
      this.error = null;
      return true;
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
      return false;
    }
  }

  async listOutcomes(serviceId: string, signatureId: string): Promise<RecalledMemory[]> {
    if (!this.ready) throw new Error('PostgreSQL is not ready');
    return this.withTenant(async (tx) => {
      const rows = await tx`
        SELECT i.service_id, i.signature_id, i.service_version, o.action_id, o.outcome, o.verified_at
        FROM remediation_outcomes o
        JOIN incidents i
          ON i.workspace_id = o.workspace_id
         AND i.id = o.incident_id
        WHERE i.service_id = ${serviceId}
          AND i.signature_id = ${signatureId}
          AND o.outcome IN ('worked', 'failed')
        ORDER BY o.verified_at ASC
        LIMIT 10001
      `;
      if (rows.length > 10000) throw new Error('PostgreSQL outcome history exceeds the 10,000-record safety limit.');
      return rows.map((row) => ({
        text: `On ${row.service_id} ${row.service_version}, for '${row.signature_id}', the action ${row.action_id} ${row.outcome}.`,
        kind: 'outcome',
        serviceId: row.service_id,
        signatureId: row.signature_id,
        version: row.service_version,
        action: row.action_id,
        outcome: row.outcome as Outcome,
        at: new Date(row.verified_at).toISOString(),
      }));
    });
  }

  async listCrossServiceOutcomes(signatureId: string, excludeServiceId: string): Promise<RecalledMemory[]> {
    if (!this.ready) throw new Error('PostgreSQL is not ready');
    return this.withTenant(async (tx) => {
      const rows = await tx`
        SELECT i.service_id, i.signature_id, i.service_version, o.action_id, o.outcome, o.verified_at
        FROM remediation_outcomes o
        JOIN incidents i
          ON i.workspace_id = o.workspace_id
         AND i.id = o.incident_id
        WHERE i.signature_id = ${signatureId}
          AND i.service_id <> ${excludeServiceId}
          AND o.outcome IN ('worked', 'failed')
        ORDER BY o.verified_at ASC, o.created_at ASC, o.id ASC
        LIMIT 10001
      `;
      if (rows.length > 10000) throw new Error('PostgreSQL cross-service outcome history exceeds the 10,000-record safety limit.');
      return rows.map((row) => ({
        text: `On ${row.service_id} ${row.service_version}, for '${row.signature_id}', the action ${row.action_id} ${row.outcome}.`,
        kind: 'outcome',
        serviceId: row.service_id,
        signatureId: row.signature_id,
        version: row.service_version,
        action: row.action_id,
        outcome: row.outcome as Outcome,
        at: new Date(row.verified_at).toISOString(),
      }));
    });
  }

  async persistOutcome(incident: Incident, decision: Decision, outcome: Outcome, dedupeToken?: string): Promise<void> {
    if (!this.ready) throw new Error('PostgreSQL is not ready');
    const severity = SIGNATURE_BY_ID.get(incident.signatureId)?.severity ?? 'sev3';
    // A retry of an idempotent request can run after a crash left its claim
    // unfinished. The token makes the durable incident unique, so that retry
    // cannot add a second set of rows.
    const externalId = dedupeToken ? `idem:${createHash('sha256').update(dedupeToken).digest('hex')}` : null;
    await this.withTenant(async (tx) => {
      const [created] = await tx`
        INSERT INTO incidents (
          workspace_id, source, external_id, service_id, signature_id, service_version,
          severity, fingerprint, summary, raw_payload
        )
        VALUES (
          ${DEMO_WORKSPACE_ID}, 'simulation', ${externalId}, ${incident.serviceId}, ${incident.signatureId},
          ${incident.version}, ${severity},
          ${[incident.serviceId, incident.signatureId, incident.version].join(':')},
          ${incident.symptom},
          ${JSON.stringify({ simulated: true })}::jsonb
        )
        ON CONFLICT (workspace_id, source, external_id) DO NOTHING
        RETURNING id
      `;
      if (!created) return;

      const [storedDecision] = await tx`
        INSERT INTO agent_decisions (
          workspace_id, incident_id, agent_version, chosen_action, decision_source,
          rationale, confidence, model, input_tokens, latency_ms, evidence
        )
        VALUES (
          ${DEMO_WORKSPACE_ID}, ${created.id}, 'relapse-demo-v1', ${decision.action},
          ${decision.source}, ${decision.reason}, ${decision.confidence}, ${decision.model ?? null},
          ${decision.tokens}, ${decision.latencyMs}, ${JSON.stringify({ trace: decision.trace, recalled: decision.recalled })}::jsonb
        )
        RETURNING id
      `;
      if (!storedDecision) throw new Error('Decision insert returned no row');

      await tx`
        INSERT INTO remediation_outcomes (
          workspace_id, incident_id, decision_id, action_id, outcome,
          verification_method, evidence
        )
        VALUES (
          ${DEMO_WORKSPACE_ID}, ${created.id}, ${storedDecision.id}, ${decision.action},
          ${outcome}, 'automated', ${JSON.stringify({ simulated: true, source: 'demo-engine' })}::jsonb
        )
      `;

      await tx`
        INSERT INTO incident_events (workspace_id, incident_id, event_type, payload)
        VALUES (
          ${DEMO_WORKSPACE_ID}, ${created.id}, 'outcome_recorded',
          ${JSON.stringify({ simulated: true, action: decision.action, outcome })}::jsonb
        )
      `;

      await tx`
        INSERT INTO audit_events (
          workspace_id, actor_type, action, resource_type, resource_id, event
        )
        VALUES (
          ${DEMO_WORKSPACE_ID}, 'agent', 'simulation.outcome_recorded',
          'incident', ${created.id}, ${JSON.stringify({ action: decision.action, outcome })}::jsonb
        )
      `;

      await tx`
        INSERT INTO outbox_events (
          workspace_id, aggregate_type, aggregate_id, event_type, payload
        )
        VALUES (
          ${DEMO_WORKSPACE_ID}, 'incident', ${created.id}, 'simulation.outcome_recorded',
          ${JSON.stringify({ action: decision.action, outcome })}::jsonb
        )
      `;
    });
  }

  async importOutcomes(bankId: string, memories: RecalledMemory[]): Promise<number> {
    if (!this.ready) throw new Error('PostgreSQL is not ready');
    const rows = memories.filter((row): row is RecalledMemory & { serviceId: string; signatureId: string; version: string; action: string; outcome: Outcome } => Boolean(
      row.kind === 'outcome' &&
      row.serviceId &&
      row.signatureId &&
      row.version &&
      row.action &&
      row.outcome &&
      SERVICE_BY_ID.get(row.serviceId)?.signatures.includes(row.signatureId) &&
      SIGNATURE_BY_ID.has(row.signatureId) &&
      VERSIONS.includes(row.version as (typeof VERSIONS)[number]) &&
      allowedActions(row.signatureId).includes(row.action)
    ));
    let imported = 0;

    for (let offset = 0; offset < rows.length; offset += 100) {
      const batch = rows.slice(offset, offset + 100);
      imported += await this.withTenant(async (tx) => {
        let count = 0;
        for (const row of batch) {
          const identity = [
            bankId,
            row.serviceId,
            row.signatureId,
            row.version,
            row.action,
            row.outcome,
            row.at ?? '',
            row.text,
          ].join('|');
          const key = createHash('sha256').update(identity).digest('hex');
          const idempotencyKey = `${bankId}:${key}`;
          const [claim] = await tx`
            INSERT INTO idempotency_records (
              workspace_id, operation, idempotency_key, request_hash, status
            )
            VALUES (${DEMO_WORKSPACE_ID}, 'hindsight-backfill', ${idempotencyKey}, ${key}, 'processing')
            ON CONFLICT (workspace_id, operation, idempotency_key) DO NOTHING
            RETURNING id
          `;
          if (!claim) continue;

          const verifiedAt = row.at && !Number.isNaN(Date.parse(row.at)) ? new Date(row.at) : new Date();
          const severity = SIGNATURE_BY_ID.get(row.signatureId as string)?.severity ?? 'sev3';
          const [incident] = await tx`
            INSERT INTO incidents (
              workspace_id, source, external_id, service_id, signature_id,
              service_version, severity, status, fingerprint, summary,
              raw_payload, opened_at, resolved_at, created_at, updated_at
            )
            VALUES (
              ${DEMO_WORKSPACE_ID}, 'hindsight', ${idempotencyKey}, ${row.serviceId},
              ${row.signatureId}, ${row.version}, ${severity}, 'resolved',
              ${key}, ${row.text}, ${JSON.stringify({ source: 'hindsight', bankId, imported: true })}::jsonb,
              ${verifiedAt}, ${verifiedAt}, ${verifiedAt}, ${verifiedAt}
            )
            RETURNING id
          `;
          if (!incident) throw new Error('Hindsight import incident insert returned no row');

          const [decision] = await tx`
            INSERT INTO agent_decisions (
              workspace_id, incident_id, agent_version, chosen_action,
              decision_source, rationale, confidence, evidence, created_at
            )
            VALUES (
              ${DEMO_WORKSPACE_ID}, ${incident.id}, 'hindsight-import-v1',
              ${row.action}, 'memory', 'Imported verified outcome from existing Hindsight memory.',
              0.9, ${JSON.stringify({ source: 'hindsight', bankId, imported: true, text: row.text })}::jsonb,
              ${verifiedAt}
            )
            RETURNING id
          `;
          if (!decision) throw new Error('Hindsight import decision insert returned no row');

          await tx`
            INSERT INTO remediation_outcomes (
              workspace_id, incident_id, decision_id, action_id, outcome,
              verification_method, evidence, verified_at, created_at
            )
            VALUES (
              ${DEMO_WORKSPACE_ID}, ${incident.id}, ${decision.id}, ${row.action},
              ${row.outcome}, 'automated',
              ${JSON.stringify({ source: 'hindsight', bankId, imported: true })}::jsonb,
              ${verifiedAt}, ${verifiedAt}
            )
          `;

          await tx`
            INSERT INTO incident_events (workspace_id, incident_id, event_type, payload, created_at)
            VALUES (
              ${DEMO_WORKSPACE_ID}, ${incident.id}, 'hindsight_backfill',
              ${JSON.stringify({ bankId, action: row.action, outcome: row.outcome })}::jsonb,
              ${verifiedAt}
            )
          `;

          await tx`
            INSERT INTO audit_events (workspace_id, actor_type, action, resource_type, resource_id, event, created_at)
            VALUES (
              ${DEMO_WORKSPACE_ID}, 'system', 'hindsight.outcome_imported',
              'incident', ${incident.id},
              ${JSON.stringify({ bankId, action: row.action, outcome: row.outcome, idempotencyKey })}::jsonb,
              now()
            )
          `;

          await tx`
            UPDATE idempotency_records
            SET status = 'completed',
                response_status = 200,
                response_body = ${JSON.stringify({ incidentId: incident.id, decisionId: decision.id })}::jsonb,
                completed_at = now()
            WHERE id = ${claim.id}
          `;
          count += 1;
        }
        return count;
      });
    }
    return imported;
  }

  async isBackfillComplete(bankId: string): Promise<boolean> {
    if (!this.ready) throw new Error('PostgreSQL is not ready');
    const [row] = await this.withTenant((tx) => tx`
      SELECT id
      FROM idempotency_records
      WHERE workspace_id = ${DEMO_WORKSPACE_ID}
        AND operation = 'hindsight-backfill-complete'
        AND idempotency_key = ${bankId}
        AND status = 'completed'
      LIMIT 1
    `);
    return Boolean(row);
  }

  async markBackfillComplete(bankId: string, counts: { scanned: number; imported: number }): Promise<void> {
    if (!this.ready) throw new Error('PostgreSQL is not ready');
    await this.withTenant(async (tx) => {
      await tx`
        INSERT INTO idempotency_records (
          workspace_id, operation, idempotency_key, request_hash, status,
          response_status, response_body, completed_at
        )
        VALUES (
          ${DEMO_WORKSPACE_ID}, 'hindsight-backfill-complete', ${bankId}, ${bankId},
          'completed', 200, ${JSON.stringify(counts)}::jsonb, now()
        )
        ON CONFLICT (workspace_id, operation, idempotency_key) DO UPDATE SET
          status = 'completed',
          response_status = 200,
          response_body = EXCLUDED.response_body,
          completed_at = now()
      `;
    });
  }

  private async withTenant<T>(work: (tx: TransactionSql) => Promise<T>): Promise<T> {
    return this.client.begin(async (tx) => {
      await tx.unsafe('SET LOCAL ROLE relapse_app');
      const [role] = await tx`SELECT current_user AS name`;
      if (role?.name !== 'relapse_app') throw new Error('PostgreSQL transaction did not assume the restricted relapse_app role.');
      await tx`SELECT set_config('app.workspace_id', ${DEMO_WORKSPACE_ID}, true)`;
      await tx`SELECT set_config('app.user_id', ${DEMO_USER_ID}, true)`;
      return work(tx);
    }) as unknown as Promise<T>;
  }

  async loadSession(sessionKey = 'public-demo'): Promise<{ results: IncidentResult[]; metrics: Metrics; failedActions: string[]; index: number } | null> {
    if (!this.ready) return null;
    return this.withTenant(async (tx) => {
      const [row] = await tx`
        SELECT results, metrics, failed_actions, next_index
        FROM interactive_sessions
        WHERE workspace_id = ${DEMO_WORKSPACE_ID}
          AND session_key = ${sessionKey}
        LIMIT 1
      `;
      if (!row) return null;
      return {
        results: typeof row.results === 'string' ? JSON.parse(row.results) as IncidentResult[] : row.results as IncidentResult[],
        metrics: typeof row.metrics === 'string' ? JSON.parse(row.metrics) as Metrics : row.metrics as Metrics,
        failedActions: typeof row.failed_actions === 'string' ? JSON.parse(row.failed_actions) as string[] : row.failed_actions as string[],
        index: row.next_index as number,
      };
    });
  }

  async persistSession(
    state: { results: IncidentResult[]; metrics: Metrics; failedActions: string[]; index: number },
    sessionKey = 'public-demo',
  ): Promise<void> {
    if (!this.ready) throw new Error('PostgreSQL is not ready');
    await this.withTenant(async (tx) => {
      await tx`
        INSERT INTO interactive_sessions (
          workspace_id, session_key, results, metrics, failed_actions, next_index, updated_at
        )
        VALUES (
          ${DEMO_WORKSPACE_ID}, ${sessionKey}, ${JSON.stringify(state.results.slice(-500))}::jsonb,
          ${JSON.stringify(state.metrics)}::jsonb, ${JSON.stringify(state.failedActions)}::jsonb, ${state.index}, now()
        )
        ON CONFLICT (workspace_id, session_key) DO UPDATE SET
          results = EXCLUDED.results,
          metrics = EXCLUDED.metrics,
          failed_actions = EXCLUDED.failed_actions,
          next_index = EXCLUDED.next_index,
          updated_at = now()
      `;
    });
  }

  /** Drop one persisted session so a visitor's "start fresh" also survives restarts. */
  async clearSession(sessionKey = 'public-demo'): Promise<void> {
    if (!this.ready) throw new Error('PostgreSQL is not ready');
    await this.withTenant(async (tx) => {
      await tx`
        DELETE FROM interactive_sessions
        WHERE workspace_id = ${DEMO_WORKSPACE_ID}
          AND session_key = ${sessionKey}
      `;
    });
  }

  // ── Durable idempotency records for retry-sensitive writes ──────────────────

  async claimIdempotency(
    scopeKey: string,
    operation: string,
    key: string,
    requestHash: string,
    ttlMs = 24 * 60 * 60 * 1000,
  ): Promise<{ state: 'new' | 'replay' | 'conflict' | 'processing'; status?: number; body?: unknown }> {
    if (!this.ready) throw new Error('PostgreSQL is not ready');
    // Scope is part of the stored key so two visitors (or a visitor and the
    // operator) can never replay each other's responses with the same key.
    const scopedKey = `${scopeKey}:${key}`;
    return this.withTenant(async (tx) => {
      await tx`
        DELETE FROM idempotency_records
        WHERE workspace_id = ${DEMO_WORKSPACE_ID}
          AND operation = ${operation}
          AND idempotency_key = ${scopedKey}
          AND (expires_at IS NULL OR expires_at < now())
      `;
      const inserted = await tx`
        INSERT INTO idempotency_records (workspace_id, operation, idempotency_key, request_hash, status, expires_at)
        VALUES (${DEMO_WORKSPACE_ID}, ${operation}, ${scopedKey}, ${requestHash}, 'processing', now() + (${ttlMs} * interval '1 millisecond'))
        ON CONFLICT (workspace_id, operation, idempotency_key) DO NOTHING
        RETURNING id
      `;
      if (inserted.length) return { state: 'new' as const };
      const rows = await tx`
        SELECT request_hash, status, response_status, response_body
        FROM idempotency_records
        WHERE workspace_id = ${DEMO_WORKSPACE_ID}
          AND operation = ${operation}
          AND idempotency_key = ${scopedKey}
        LIMIT 1
      `;
      const row = rows[0];
      if (!row) return { state: 'processing' as const };
      if (row.request_hash !== requestHash) return { state: 'conflict' as const };
      if (row.status === 'completed') {
        return { state: 'replay' as const, status: row.response_status ?? 200, body: parseJson(row.response_body) };
      }
      if (row.status === 'failed') {
        const retaken = await tx`
          UPDATE idempotency_records
          SET status = 'processing', expires_at = now() + (${ttlMs} * interval '1 millisecond'), created_at = now()
          WHERE workspace_id = ${DEMO_WORKSPACE_ID}
            AND operation = ${operation}
            AND idempotency_key = ${scopedKey}
            AND status = 'failed'
          RETURNING id
        `;
        if (retaken.length) return { state: 'new' as const };
      }
      if (row.status === 'processing') {
        // A crashed or abandoned request can leave a claim in 'processing'.
        // The claim is a 3-minute lease (longer than the 120 s server request
        // timeout), so a retry can take it over after the lease. Resetting
        // created_at stops a second concurrent retry from taking it as well.
        const retaken = await tx`
          UPDATE idempotency_records
          SET expires_at = now() + (${ttlMs} * interval '1 millisecond'), created_at = now()
          WHERE workspace_id = ${DEMO_WORKSPACE_ID}
            AND operation = ${operation}
            AND idempotency_key = ${scopedKey}
            AND status = 'processing'
            AND created_at < now() - interval '3 minutes'
          RETURNING id
        `;
        if (retaken.length) return { state: 'new' as const };
      }
      return { state: 'processing' as const };
    });
  }

  async completeIdempotency(scopeKey: string, operation: string, key: string, status: number, body: unknown): Promise<void> {
    if (!this.ready) return;
    const scopedKey = `${scopeKey}:${key}`;
    await this.withTenant(async (tx) => {
      await tx`
        UPDATE idempotency_records
        SET status = 'completed', response_status = ${status}, response_body = ${JSON.stringify(body)}::jsonb, completed_at = now()
        WHERE workspace_id = ${DEMO_WORKSPACE_ID}
          AND operation = ${operation}
          AND idempotency_key = ${scopedKey}
          AND status = 'processing'
      `;
    });
  }

  /** Release an unfinished claim so a failed attempt can be retried with the same key. */
  async releaseIdempotency(scopeKey: string, operation: string, key: string): Promise<void> {
    if (!this.ready) return;
    const scopedKey = `${scopeKey}:${key}`;
    await this.withTenant(async (tx) => {
      await tx`
        DELETE FROM idempotency_records
        WHERE workspace_id = ${DEMO_WORKSPACE_ID}
          AND operation = ${operation}
          AND idempotency_key = ${scopedKey}
          AND status <> 'completed'
      `;
    });
  }

  // ── Durable Agent Guard approvals ────────────────────────────────────────────

  private async expireApprovals(tx: TransactionSql, scopeKey: string): Promise<void> {
    await tx`
      UPDATE approvals
      SET status = 'expired', updated_at = now()
      WHERE workspace_id = ${DEMO_WORKSPACE_ID}
        AND scope_key = ${scopeKey}
        AND status = 'pending'
        AND expires_at IS NOT NULL
        AND expires_at < now()
    `;
  }

  /** Insert an escalation, or return the identical pending one already queued. */
  async enqueueApproval(
    input: Omit<ApprovalEntry, 'id' | 'at' | 'status' | 'expiresAt'>,
    scopeKey = 'operator',
  ): Promise<ApprovalEntry> {
    if (!this.ready) throw new Error('PostgreSQL is not ready');
    return this.withTenant(async (tx) => {
      await this.expireApprovals(tx, scopeKey);
      const existing = await tx`
        SELECT * FROM approvals
        WHERE workspace_id = ${DEMO_WORKSPACE_ID}
          AND scope_key = ${scopeKey}
          AND status = 'pending'
          AND domain = ${input.domain}
          AND subject = ${input.subject}
          AND service_version = ${input.version}
          AND signature = ${input.signature}
          AND action = ${input.action}
          AND rule = ${input.rule}
        LIMIT 1
      `;
      if (existing[0]) return mapApproval(existing[0]);
      const expiresAt = new Date(Date.now() + APPROVAL_TTL_MS);
      const inserted = await tx`
        INSERT INTO approvals (
          workspace_id, scope_key, request_id, domain, subject, service_version,
          signature, action, env, rule, reason, status, expires_at
        )
        VALUES (
          ${DEMO_WORKSPACE_ID}, ${scopeKey}, ${input.requestId}, ${input.domain}, ${input.subject}, ${input.version},
          ${input.signature}, ${input.action}, ${input.env}, ${input.rule}, ${input.reason}, 'pending', ${expiresAt}
        )
        ON CONFLICT (workspace_id, scope_key, domain, subject, service_version, signature, action, rule)
          WHERE status = 'pending'
          DO NOTHING
        RETURNING *
      `;
      if (inserted[0]) return mapApproval(inserted[0]);
      const raced = await tx`
        SELECT * FROM approvals
        WHERE workspace_id = ${DEMO_WORKSPACE_ID}
          AND scope_key = ${scopeKey}
          AND status = 'pending'
          AND domain = ${input.domain}
          AND subject = ${input.subject}
          AND service_version = ${input.version}
          AND signature = ${input.signature}
          AND action = ${input.action}
          AND rule = ${input.rule}
        LIMIT 1
      `;
      if (!raced[0]) throw new Error('Approval enqueue did not return a row');
      return mapApproval(raced[0]);
    });
  }

  async listApprovals(scopeKey = 'operator'): Promise<ApprovalEntry[]> {
    if (!this.ready) throw new Error('PostgreSQL is not ready');
    return this.withTenant(async (tx) => {
      await this.expireApprovals(tx, scopeKey);
      const rows = await tx`
        SELECT * FROM approvals
        WHERE workspace_id = ${DEMO_WORKSPACE_ID}
          AND scope_key = ${scopeKey}
        ORDER BY created_at ASC, id ASC
      `;
      return rows.map((row) => mapApproval(row));
    });
  }

  async decideApproval(
    id: string,
    input: { decision: ApprovalDecision; approver: string; reason: string },
    scopeKey = 'operator',
  ): Promise<DecideResult> {
    if (!this.ready) throw new Error('PostgreSQL is not ready');
    if (!UUID_RE.test(id)) return { ok: false, error: 'not-found' };
    return this.withTenant(async (tx) => {
      await this.expireApprovals(tx, scopeKey);
      const rows = await tx`
        SELECT * FROM approvals
        WHERE workspace_id = ${DEMO_WORKSPACE_ID}
          AND scope_key = ${scopeKey}
          AND id = ${id}::uuid
        FOR UPDATE
      `;
      const row = rows[0];
      if (!row) return { ok: false, error: 'not-found' };
      if (row.status !== 'pending') return { ok: false, error: 'already-decided' };
      const status = input.decision === 'approve' ? 'approved' : 'denied';
      const updated = await tx`
        UPDATE approvals
        SET status = ${status}, decided_by = ${input.approver}, decided_at = now(),
            decision_reason = ${input.reason}, updated_at = now()
        WHERE workspace_id = ${DEMO_WORKSPACE_ID}
          AND scope_key = ${scopeKey}
          AND id = ${id}::uuid
        RETURNING *
      `;
      if (!updated[0]) throw new Error('Approval update returned no row');
      return { ok: true, entry: mapApproval(updated[0]) };
    });
  }

  /** Revoke a pending or approved, unconsumed approval. */
  async revokeApproval(id: string, input: { approver: string; reason: string }, scopeKey = 'operator'): Promise<DecideResult> {
    if (!this.ready) throw new Error('PostgreSQL is not ready');
    if (!UUID_RE.test(id)) return { ok: false, error: 'not-found' };
    return this.withTenant(async (tx) => {
      await this.expireApprovals(tx, scopeKey);
      const rows = await tx`
        SELECT * FROM approvals
        WHERE workspace_id = ${DEMO_WORKSPACE_ID}
          AND scope_key = ${scopeKey}
          AND id = ${id}::uuid
        FOR UPDATE
      `;
      const row = rows[0];
      if (!row) return { ok: false, error: 'not-found' };
      if (row.consumed_at) return { ok: false, error: 'already-consumed' };
      if (row.status !== 'pending' && row.status !== 'approved') return { ok: false, error: 'already-decided' };
      const updated = await tx`
        UPDATE approvals
        SET status = 'revoked', revoked_by = ${input.approver}, revoked_at = now(),
            decision_reason = ${input.reason}, updated_at = now()
        WHERE workspace_id = ${DEMO_WORKSPACE_ID}
          AND scope_key = ${scopeKey}
          AND id = ${id}::uuid
        RETURNING *
      `;
      if (!updated[0]) throw new Error('Approval revoke returned no row');
      return { ok: true, entry: mapApproval(updated[0]) };
    });
  }

  /**
   * Single-use execution authorization. Locks the row, checks status, expiry and
   * that subject/version/signature/action all match, then marks it consumed.
   * A second call can never consume the same approval.
   */
  async authorizeExecution(
    id: string,
    request: { subject: string; version: string; signature: string; action: string },
    executionId: string,
    scopeKey = 'operator',
  ): Promise<DecideResult> {
    if (!this.ready) throw new Error('PostgreSQL is not ready');
    if (!UUID_RE.test(id)) return { ok: false, error: 'not-found' };
    return this.withTenant(async (tx) => {
      await this.expireApprovals(tx, scopeKey);
      const rows = await tx`
        SELECT * FROM approvals
        WHERE workspace_id = ${DEMO_WORKSPACE_ID}
          AND scope_key = ${scopeKey}
          AND id = ${id}::uuid
        FOR UPDATE
      `;
      const row = rows[0];
      if (!row) return { ok: false, error: 'not-found' };
      if (row.consumed_at) return { ok: false, error: 'already-consumed' };
      if (row.status === 'expired') return { ok: false, error: 'expired' };
      if (row.status !== 'approved') return { ok: false, error: 'not-approved' };
      if (
        row.subject !== request.subject ||
        row.service_version !== request.version ||
        row.signature !== request.signature ||
        row.action !== request.action
      ) {
        return { ok: false, error: 'mismatch' };
      }
      const updated = await tx`
        UPDATE approvals
        SET consumed_at = now(), execution_id = ${executionId}, updated_at = now()
        WHERE workspace_id = ${DEMO_WORKSPACE_ID}
          AND scope_key = ${scopeKey}
          AND id = ${id}::uuid
        RETURNING *
      `;
      if (!updated[0]) throw new Error('Approval consume returned no row');
      return { ok: true, entry: mapApproval(updated[0]) };
    });
  }

  // ── Append-only audit events ────────────────────────────────────────────────

  async recordAudit(input: {
    actorType: 'user' | 'agent' | 'integration' | 'system';
    action: string;
    resourceType: string;
    resourceId?: string | null;
    requestId?: string | null;
    event?: Record<string, unknown>;
  }): Promise<void> {
    if (!this.ready) throw new Error('PostgreSQL is not ready');
    const resourceId = input.resourceId && UUID_RE.test(input.resourceId) ? input.resourceId : null;
    await this.withTenant(async (tx) => {
      await tx`
        INSERT INTO audit_events (workspace_id, actor_type, action, resource_type, resource_id, request_id, event)
        VALUES (
          ${DEMO_WORKSPACE_ID}, ${input.actorType}, ${input.action}, ${input.resourceType},
          ${resourceId}, ${input.requestId ?? null}, ${JSON.stringify(input.event ?? {})}::jsonb
        )
      `;
    });
  }

  async listAudit(limit = 100): Promise<Record<string, unknown>[]> {
    if (!this.ready) throw new Error('PostgreSQL is not ready');
    const bounded = Math.min(Math.max(Math.trunc(limit), 1), 500);
    return this.withTenant(async (tx) => {
      const rows = await tx`
        SELECT id, actor_type, action, resource_type, resource_id, request_id, event, created_at
        FROM audit_events
        WHERE workspace_id = ${DEMO_WORKSPACE_ID}
        ORDER BY created_at DESC, id DESC
        LIMIT ${bounded}
      `;
      return rows.map((row) => ({
        id: String(row.id),
        actorType: String(row.actor_type),
        action: String(row.action),
        resourceType: String(row.resource_type),
        resourceId: row.resource_id ? String(row.resource_id) : null,
        requestId: row.request_id ? String(row.request_id) : null,
        event: parseJson(row.event),
        at: isoTimestamp(row.created_at),
      }));
    });
  }

  // ── Durable incident history and timelines ────────────────────────────────

  async listIncidents(limit = 50): Promise<Record<string, unknown>[]> {
    if (!this.ready) throw new Error('PostgreSQL is not ready');
    const bounded = Math.min(Math.max(Math.trunc(limit), 1), 200);
    return this.withTenant(async (tx) => {
      const rows = await tx`
        SELECT i.id, i.source, i.service_id, i.signature_id, i.service_version,
               i.severity, i.status, i.summary, i.opened_at, i.resolved_at, i.created_at,
               d.chosen_action, d.decision_source, d.confidence, d.rationale, d.created_at AS decided_at,
               o.action_id AS outcome_action, o.outcome, o.verified_at
        FROM incidents i
        LEFT JOIN LATERAL (
          SELECT chosen_action, decision_source, confidence, rationale, created_at
          FROM agent_decisions
          WHERE workspace_id = i.workspace_id AND incident_id = i.id
          ORDER BY created_at DESC LIMIT 1
        ) d ON true
        LEFT JOIN LATERAL (
          SELECT action_id, outcome, verified_at
          FROM remediation_outcomes
          WHERE workspace_id = i.workspace_id AND incident_id = i.id
          ORDER BY created_at DESC LIMIT 1
        ) o ON true
        WHERE i.workspace_id = ${DEMO_WORKSPACE_ID}
        ORDER BY i.created_at DESC, i.id DESC
        LIMIT ${bounded}
      `;
      return rows.map((row) => ({
        id: String(row.id),
        source: String(row.source),
        serviceId: String(row.service_id),
        signatureId: String(row.signature_id),
        version: String(row.service_version),
        severity: String(row.severity),
        status: String(row.status),
        summary: String(row.summary ?? ''),
        openedAt: isoTimestamp(row.opened_at),
        resolvedAt: optionalIso(row.resolved_at) ?? null,
        createdAt: isoTimestamp(row.created_at),
        decision: row.chosen_action
          ? {
              action: String(row.chosen_action),
              source: String(row.decision_source),
              confidence: Number(row.confidence),
              rationale: String(row.rationale ?? ''),
              at: isoTimestamp(row.decided_at),
            }
          : null,
        outcome: row.outcome
          ? { action: String(row.outcome_action), outcome: String(row.outcome), verifiedAt: isoTimestamp(row.verified_at) }
          : null,
      }));
    });
  }

  async getIncidentTimeline(id: string): Promise<Record<string, unknown> | null> {
    if (!this.ready) throw new Error('PostgreSQL is not ready');
    if (!UUID_RE.test(id)) return null;
    return this.withTenant(async (tx) => {
      const incidentRows = await tx`
        SELECT * FROM incidents
        WHERE workspace_id = ${DEMO_WORKSPACE_ID} AND id = ${id}::uuid
        LIMIT 1
      `;
      const incident = incidentRows[0];
      if (!incident) return null;
      const [decisions, outcomes, events, approvals, audit] = await Promise.all([
        tx`SELECT * FROM agent_decisions WHERE workspace_id = ${DEMO_WORKSPACE_ID} AND incident_id = ${id}::uuid ORDER BY created_at ASC`,
        tx`SELECT * FROM remediation_outcomes WHERE workspace_id = ${DEMO_WORKSPACE_ID} AND incident_id = ${id}::uuid ORDER BY created_at ASC`,
        tx`SELECT * FROM incident_events WHERE workspace_id = ${DEMO_WORKSPACE_ID} AND incident_id = ${id}::uuid ORDER BY created_at ASC`,
        tx`SELECT * FROM approvals WHERE workspace_id = ${DEMO_WORKSPACE_ID} AND incident_id = ${id}::uuid ORDER BY created_at ASC`,
        tx`SELECT * FROM audit_events WHERE workspace_id = ${DEMO_WORKSPACE_ID} AND resource_type = 'incident' AND resource_id = ${id}::uuid ORDER BY created_at ASC`,
      ]);
      return {
        incident: {
          id: String(incident.id),
          source: String(incident.source),
          serviceId: String(incident.service_id),
          signatureId: String(incident.signature_id),
          version: String(incident.service_version),
          severity: String(incident.severity),
          status: String(incident.status),
          summary: String(incident.summary ?? ''),
          openedAt: isoTimestamp(incident.opened_at),
          resolvedAt: optionalIso(incident.resolved_at) ?? null,
          createdAt: isoTimestamp(incident.created_at),
        },
        decisions: decisions.map((row) => ({
          id: String(row.id), action: String(row.chosen_action), source: String(row.decision_source),
          confidence: Number(row.confidence), rationale: String(row.rationale ?? ''), at: isoTimestamp(row.created_at),
        })),
        outcomes: outcomes.map((row) => ({
          id: String(row.id), action: String(row.action_id), outcome: String(row.outcome),
          verificationMethod: String(row.verification_method), verifiedAt: isoTimestamp(row.verified_at),
        })),
        events: events.map((row) => ({
          id: String(row.id), type: String(row.event_type), payload: parseJson(row.payload), at: isoTimestamp(row.created_at),
        })),
        approvals: approvals.map((row) => mapApproval(row)),
        audit: audit.map((row) => ({
          id: String(row.id), action: String(row.action), actorType: String(row.actor_type), event: parseJson(row.event), at: isoTimestamp(row.created_at),
        })),
      };
    });
  }

  /** Persist a guarded outcome (any domain/subject) into the exact outcome store. */
  async persistGuardOutcome(input: GuardOutcome, at = new Date(), dedupeToken?: string): Promise<void> {
    if (!this.ready) throw new Error('PostgreSQL is not ready');
    const severity = SIGNATURE_BY_ID.get(input.context.signature)?.severity ?? 'sev3';
    const externalId = dedupeToken
      ? `guard:idem:${createHash('sha256').update(dedupeToken).digest('hex')}`
      : `guard:${createHash('sha256')
        .update([input.domain, input.subject, input.context.version, input.context.signature, input.action, input.outcome, at.toISOString()].join('|'))
        .digest('hex')}`;
    await this.withTenant(async (tx) => {
      const [incident] = await tx`
        INSERT INTO incidents (
          workspace_id, source, external_id, service_id, signature_id, service_version,
          severity, status, fingerprint, summary, raw_payload, opened_at, resolved_at, created_at, updated_at
        )
        VALUES (
          ${DEMO_WORKSPACE_ID}, 'guard', ${externalId}, ${input.subject}, ${input.context.signature},
          ${input.context.version}, ${severity}, 'resolved',
          ${[input.subject, input.context.signature, input.context.version].join(':')},
          ${`Guarded ${input.domain} action ${input.action} on ${input.subject} ${input.context.version}: ${input.outcome}.`},
          ${JSON.stringify({ simulated: true, domain: input.domain })}::jsonb,
          ${at}, ${at}, ${at}, ${at}
        )
        ON CONFLICT (workspace_id, source, external_id) DO NOTHING
        RETURNING id
      `;
      if (!incident) return;
      const [decision] = await tx`
        INSERT INTO agent_decisions (
          workspace_id, incident_id, agent_version, chosen_action, decision_source,
          rationale, confidence, evidence, created_at
        )
        VALUES (
          ${DEMO_WORKSPACE_ID}, ${incident.id}, 'guard-outcome-v1', ${input.action}, 'memory',
          'Recorded guarded outcome.', 0.9,
          ${JSON.stringify({ source: 'guard', domain: input.domain, simulated: true })}::jsonb, ${at}
        )
        RETURNING id
      `;
      if (!decision) throw new Error('Guard outcome decision insert returned no row');
      await tx`
        INSERT INTO remediation_outcomes (
          workspace_id, incident_id, decision_id, action_id, outcome,
          verification_method, evidence, verified_at, created_at
        )
        VALUES (
          ${DEMO_WORKSPACE_ID}, ${incident.id}, ${decision.id}, ${input.action}, ${input.outcome},
          'automated', ${JSON.stringify({ source: 'guard', domain: input.domain, simulated: true })}::jsonb,
          ${at}, ${at}
        )
      `;
      await tx`
        INSERT INTO incident_events (workspace_id, incident_id, event_type, payload, created_at)
        VALUES (${DEMO_WORKSPACE_ID}, ${incident.id}, 'outcome_recorded', ${JSON.stringify({ action: input.action, outcome: input.outcome, domain: input.domain })}::jsonb, ${at})
      `;
      await tx`
        INSERT INTO audit_events (workspace_id, actor_type, action, resource_type, resource_id, event)
        VALUES (${DEMO_WORKSPACE_ID}, 'agent', 'guard.outcome_recorded', 'incident', ${incident.id}, ${JSON.stringify({ domain: input.domain, subject: input.subject, version: input.context.version, signature: input.context.signature, action: input.action, outcome: input.outcome })}::jsonb)
      `;
      await tx`
        INSERT INTO outbox_events (workspace_id, aggregate_type, aggregate_id, event_type, payload)
        VALUES (${DEMO_WORKSPACE_ID}, 'incident', ${incident.id}, 'guard.outcome_recorded', ${JSON.stringify({ action: input.action, outcome: input.outcome })}::jsonb)
      `;
    });
  }

  async close(): Promise<void> {
    this.ready = false;
    await this.client.end({ timeout: 5 });
  }
}
