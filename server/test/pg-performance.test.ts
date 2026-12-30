import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import postgres from 'postgres';
import { DEMO_WORKSPACE_ID } from '../src/database.js';

/**
 * Query-plan verification against real PostgreSQL with enough rows for the
 * planner to prefer the indexes added by migrations 001 and 006. Runs only
 * with TEST_MIGRATION_DATABASE_URL set (scripts/pg-test.mjs provides an
 * embedded server).
 */
const adminUrl = process.env.TEST_MIGRATION_DATABASE_URL;

describe.skipIf(!adminUrl)('PostgreSQL query plans for history and timeline queries', () => {
  const admin = postgres(adminUrl ?? '', { max: 2, prepare: false, onnotice: () => {} });
  const incidentIds: string[] = [];

  const planText = (rows: { 'QUERY PLAN'?: unknown }[]): string => JSON.stringify(rows.map((row) => row['QUERY PLAN'] ?? row));

  beforeAll(async () => {
    // Isolate the dataset from other test files and make the tables large
    // enough that a sequential scan is no longer the planner's cheap choice.
    const inserted = await admin`
      INSERT INTO incidents (workspace_id, source, external_id, service_id, signature_id, service_version, severity, status, fingerprint, summary, created_at, opened_at)
      SELECT ${DEMO_WORKSPACE_ID}, 'perf', 'perf-' || g, 'checkout-api', 'db-pool-exhaustion', 'v1', 'sev2', 'resolved',
             'perf-' || g, 'plan check', now() - (g || ' minutes')::interval, now() - (g || ' minutes')::interval
      FROM generate_series(1, 1200) AS g
      RETURNING id
    `;
    for (const row of inserted) incidentIds.push(String(row.id));

    await admin`
      INSERT INTO remediation_outcomes (workspace_id, incident_id, action_id, outcome, verification_method, verified_at, created_at)
      SELECT ${DEMO_WORKSPACE_ID}, i.id, 'raise_pool_size', 'worked', 'automated', i.created_at, i.created_at
      FROM incidents i WHERE i.source = 'perf'
    `;
    await admin`
      INSERT INTO audit_events (workspace_id, actor_type, action, resource_type, resource_id, request_id, event, created_at)
      SELECT ${DEMO_WORKSPACE_ID}, 'system', 'perf.check', 'incident', i.id, 'perf-req', '{}'::jsonb, i.created_at
      FROM incidents i WHERE i.source = 'perf'
    `;
    await admin`ANALYZE incidents`;
    await admin`ANALYZE remediation_outcomes`;
    await admin`ANALYZE audit_events`;
  });

  afterAll(async () => {
    await admin`DELETE FROM remediation_outcomes WHERE incident_id IN (SELECT id FROM incidents WHERE source = 'perf')`;
    await admin`DELETE FROM audit_events WHERE request_id = 'perf-req'`;
    await admin`DELETE FROM incidents WHERE source = 'perf'`;
    await admin.end({ timeout: 5 });
  });

  it('uses the recency index for the operator incident history query', async () => {
    const rows = await admin`EXPLAIN (FORMAT JSON) SELECT id FROM incidents WHERE workspace_id = ${DEMO_WORKSPACE_ID} ORDER BY created_at DESC, id DESC LIMIT 50`;
    const plan = planText(rows as { 'QUERY PLAN'?: unknown }[]);
    expect(plan).toContain('incidents_workspace_recent_idx');
    expect(plan).not.toContain('Seq Scan on public.incidents');
  });

  it('uses the timeline index for audit history and the incident index for outcome lookup', async () => {
    const auditPlan = planText((await admin`EXPLAIN (FORMAT JSON) SELECT id FROM audit_events WHERE workspace_id = ${DEMO_WORKSPACE_ID} ORDER BY created_at DESC, id DESC LIMIT 100`) as { 'QUERY PLAN'?: unknown }[]);
    expect(auditPlan).toContain('audit_events_timeline_idx');
    expect(auditPlan).not.toContain('Seq Scan on public.audit_events');

    const target = String(incidentIds[0] ?? '');
    const outcomePlan = planText((await admin`EXPLAIN (FORMAT JSON) SELECT action_id FROM remediation_outcomes WHERE workspace_id = ${DEMO_WORKSPACE_ID} AND incident_id = ${target}::uuid ORDER BY created_at DESC LIMIT 1`) as { 'QUERY PLAN'?: unknown }[]);
    expect(outcomePlan).toContain('remediation_outcomes_incident_idx');
    expect(outcomePlan).not.toContain('Seq Scan on public.remediation_outcomes');
  });
});
