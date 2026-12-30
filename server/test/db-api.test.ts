import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import postgres from 'postgres';
import { Context } from '../src/context.js';
import { Database } from '../src/database.js';
import { buildServer } from '../src/server.js';
import type { ApprovalEntry } from '../src/approvals.js';
import type { IncidentResult, Metrics } from '../src/types.js';

/**
 * Real PostgreSQL API integration tests. They run only when TEST_DATABASE_URL
 * and TEST_MIGRATION_DATABASE_URL point at a real PostgreSQL server (see
 * scripts/pg-test.mjs for an ephemeral embedded server). Nothing here is mocked.
 */
const runtimeUrl = process.env.TEST_DATABASE_URL;
const migrationUrl = process.env.TEST_MIGRATION_DATABASE_URL;

describe.skipIf(!runtimeUrl || !migrationUrl)('PostgreSQL-backed API persistence', () => {
  let database: Database;
  let app: Awaited<ReturnType<typeof buildServer>>;
  let cookie = '';
  const subject = `pg-api-${Date.now()}`;

  const request = (options: { method: 'GET' | 'POST'; url: string; payload?: Record<string, unknown>; headers?: Record<string, string> }) =>
    app.inject({ ...options, headers: { cookie, ...(options.headers ?? {}) } });

  beforeAll(async () => {
    database = new Database(runtimeUrl ?? '');
    await database.initialize(true, migrationUrl ?? '');
    app = await buildServer(new Context({ database }));
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'operator@example.test', password: 'test-operator-password' } });
    expect(login.statusCode).toBe(200);
    const raw = login.headers['set-cookie'];
    cookie = (Array.isArray(raw) ? raw[0] : raw)?.split(';')[0] ?? '';
  });

  afterAll(async () => {
    await app.close();
  });

  const guardProd = () => request({
    method: 'POST',
    url: '/api/guard',
    payload: { domain: 'sre', subject, context: { version: 'v1', signature: 'db-pool-exhaustion', env: 'prod' }, proposedAction: 'raise_pool_size' },
  });

  it('persists an escalation, dedupes concurrent ones, and survives a new pool', async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => guardProd()));
    for (const res of results) expect(res.statusCode).toBe(200);
    const queue = (await request({ method: 'GET', url: '/api/approvals' })).json() as { pending: ApprovalEntry[]; entries: ApprovalEntry[]; durable: boolean };
    expect(queue.durable).toBe(true);
    const pending = queue.pending.filter((entry) => entry.subject === subject);
    expect(pending).toHaveLength(1);
    expect(pending[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(pending[0]?.expiresAt).toBeTruthy();

    // A new pool (process replacement) reads the same durable row.
    const fresh = new Database(runtimeUrl ?? '');
    try {
      await fresh.initialize(false, '');
      const entries = await fresh.listApprovals('operator');
      expect(entries.some((entry) => entry.id === pending[0]?.id && entry.status === 'pending')).toBe(true);
    } finally {
      await fresh.close();
    }
  });

  it('allows exactly one of many concurrent decisions', async () => {
    const queue = (await request({ method: 'GET', url: '/api/approvals' })).json() as { pending: ApprovalEntry[] };
    const pending = queue.pending.find((entry) => entry.subject === subject);
    expect(pending).toBeTruthy();
    const decisions = await Promise.all(
      Array.from({ length: 5 }, (_, i) => request({
        method: 'POST',
        url: '/api/approvals/decide',
        payload: { id: pending?.id, decision: i % 2 === 0 ? 'approve' : 'deny', approver: `ada${i}@example.test`, reason: 'concurrency probe' },
      })),
    );
    const statuses = decisions.map((res) => res.statusCode).sort();
    expect(statuses).toEqual([200, 409, 409, 409, 409]);
  });

  it('authorizes one simulated execution, rejects reuse and mismatch, and records audit', async () => {
    // Create a fresh escalation, approve it, then execute.
    const newSubject = `${subject}-exec`;
    const guarded = await request({
      method: 'POST', url: '/api/guard',
      payload: { domain: 'sre', subject: newSubject, context: { version: 'v1', signature: 'db-pool-exhaustion', env: 'prod' }, proposedAction: 'raise_pool_size' },
    });
    expect(guarded.statusCode).toBe(200);
    const entries = await database.listApprovals('operator');
    const pending = entries.find((entry) => entry.subject === newSubject && entry.status === 'pending');
    expect(pending).toBeTruthy();

    // Not approved yet -> cannot execute.
    const early = await request({ method: 'POST', url: '/api/execute', payload: { approvalId: pending?.id, subject: newSubject, version: 'v1', signature: 'db-pool-exhaustion', action: 'raise_pool_size' } });
    expect(early.statusCode).toBe(409);

    const approved = await request({ method: 'POST', url: '/api/approvals/decide', payload: { id: pending?.id, decision: 'approve', approver: 'ada@example.test', reason: 'window approved' } });
    expect(approved.statusCode).toBe(200);

    // Wrong action -> mismatch, approval stays usable.
    const mismatch = await request({ method: 'POST', url: '/api/execute', payload: { approvalId: pending?.id, subject: newSubject, version: 'v1', signature: 'db-pool-exhaustion', action: 'restart_pods' } });
    expect(mismatch.statusCode).toBe(409);

    const [first, second] = await Promise.all([
      request({ method: 'POST', url: '/api/execute', payload: { approvalId: pending?.id, subject: newSubject, version: 'v1', signature: 'db-pool-exhaustion', action: 'raise_pool_size' } }),
      request({ method: 'POST', url: '/api/execute', payload: { approvalId: pending?.id, subject: newSubject, version: 'v1', signature: 'db-pool-exhaustion', action: 'raise_pool_size' } }),
    ]);
    const codes = [first.statusCode, second.statusCode].sort();
    expect(codes).toEqual([200, 409]);
    const okBody = (first.statusCode === 200 ? first : second).json() as { simulated: boolean; executionId: string; approval: ApprovalEntry; plan: { simulated: boolean } };
    expect(okBody.simulated).toBe(true);
    expect(okBody.executionId).toMatch(/^exec_/);
    expect(okBody.approval.consumedAt).toBeTruthy();
    expect(okBody.plan.simulated).toBe(true);

    const audit = (await request({ method: 'GET', url: '/api/audit?limit=200' })).json() as { events: { action: string; event: Record<string, unknown> }[] };
    expect(audit.events.some((event) => event.action === 'execution.simulated' && event.event.subject === newSubject)).toBe(true);
    expect(audit.events.some((event) => event.action === 'approval.approved')).toBe(true);
    expect(audit.events.some((event) => event.action === 'guard.evaluated')).toBe(true);
  });

  it('rejects a revoked approval and an expired approval', async () => {
    const revokeSubject = `${subject}-revoke`;
    await request({
      method: 'POST', url: '/api/guard',
      payload: { domain: 'sre', subject: revokeSubject, context: { version: 'v1', signature: 'db-pool-exhaustion', env: 'prod' }, proposedAction: 'raise_pool_size' },
    });
    const entries = await database.listApprovals('operator');
    const pending = entries.find((entry) => entry.subject === revokeSubject && entry.status === 'pending');
    expect(pending).toBeTruthy();
    const revoked = await request({ method: 'POST', url: '/api/approvals/revoke', payload: { id: pending?.id, approver: 'ada@example.test', reason: 'not needed' } });
    expect(revoked.statusCode).toBe(200);
    expect((revoked.json() as { entry: ApprovalEntry }).entry.status).toBe('revoked');
    const decideRevoked = await request({ method: 'POST', url: '/api/approvals/decide', payload: { id: pending?.id, decision: 'approve', approver: 'ada@example.test', reason: 'late' } });
    expect(decideRevoked.statusCode).toBe(409);

    // Expire a pending row directly (simulating 24h passing) and try to approve it.
    const expireSubject = `${subject}-expire`;
    await request({
      method: 'POST', url: '/api/guard',
      payload: { domain: 'sre', subject: expireSubject, context: { version: 'v1', signature: 'db-pool-exhaustion', env: 'prod' }, proposedAction: 'raise_pool_size' },
    });
    const pendingExpire = (await database.listApprovals('operator')).find((entry) => entry.subject === expireSubject && entry.status === 'pending');
    expect(pendingExpire).toBeTruthy();
    const { default: postgres } = await import('postgres');
    const admin = postgres(migrationUrl ?? '', { max: 1, prepare: false });
    try {
      await admin`UPDATE approvals SET expires_at = now() - interval '1 minute' WHERE id = ${pendingExpire?.id ?? ''}::text::uuid`;
    } finally {
      await admin.end({ timeout: 5 });
    }
    const listAfter = (await request({ method: 'GET', url: '/api/approvals' })).json() as { entries: ApprovalEntry[] };
    expect(listAfter.entries.find((entry) => entry.id === pendingExpire?.id)?.status).toBe('expired');
    const approveExpired = await request({ method: 'POST', url: '/api/approvals/decide', payload: { id: pendingExpire?.id, decision: 'approve', approver: 'ada@example.test', reason: 'too late' } });
    expect(approveExpired.statusCode).toBe(409);
  });

  it('persists guarded outcomes, incident history and a complete timeline', async () => {
    const outcomeSubject = `${subject}-outcome`;
    const recorded = await request({
      method: 'POST', url: '/api/outcome',
      payload: { domain: 'sre', subject: outcomeSubject, context: { version: 'v1', signature: 'db-pool-exhaustion' }, action: 'raise_pool_size', outcome: 'worked' },
    });
    expect(recorded.statusCode).toBe(200);

    // The exact outcome is durable and readable by the agent's outcome query.
    const outcomes = await database.listOutcomes(outcomeSubject, 'db-pool-exhaustion');
    expect(outcomes.some((row) => row.action === 'raise_pool_size' && row.outcome === 'worked')).toBe(true);

    const history = (await request({ method: 'GET', url: '/api/incidents?limit=50' })).json() as { incidents: { id: string; serviceId: string; source: string }[]; durable: boolean };
    expect(history.durable).toBe(true);
    const incident = history.incidents.find((row) => row.serviceId === outcomeSubject && row.source === 'guard');
    expect(incident).toBeTruthy();

    const timeline = await request({ method: 'GET', url: `/api/incidents/${incident?.id}` });
    expect(timeline.statusCode).toBe(200);
    const body = timeline.json() as { incident: { id: string }; decisions: unknown[]; outcomes: unknown[]; events: unknown[]; audit: unknown[] };
    expect(body.incident.id).toBe(incident?.id);
    expect(body.decisions.length).toBeGreaterThanOrEqual(1);
    expect(body.outcomes.length).toBeGreaterThanOrEqual(1);
    expect(body.events.length).toBeGreaterThanOrEqual(1);
    expect(body.audit.length).toBeGreaterThanOrEqual(1);

    const missing = await request({ method: 'GET', url: '/api/incidents/00000000-0000-4000-8000-0000000000ff' });
    expect(missing.statusCode).toBe(404);
    const invalid = await request({ method: 'GET', url: '/api/incidents/not-a-uuid' });
    expect(invalid.statusCode).toBe(404);
  });
  it('reclaims a stale processing claim after the lease and keeps durable rows single', async () => {
    const admin = postgres(migrationUrl ?? '', { max: 1, prepare: false, onnotice: () => {} });
    const outcomeKey = `stale-outcome-${Date.now()}`;
    const incidentKey = `stale-incident-${Date.now()}`;
    const outcomeSubject = `pg-stale-${Date.now()}`;
    const outcomePayload = { domain: 'sre', subject: outcomeSubject, context: { version: 'v1', signature: 'db-pool-exhaustion' }, action: 'raise_pool_size', outcome: 'failed' };
    // A service/signature not used by database.test.ts: both files share this database.
    const incidentPayload = { serviceId: 'search-indexer', signatureId: 'oom-kill', version: 'v1' };
    const scope = 'operator';
    try {
      // Outcome: first write succeeds, then simulate a crash that left the claim
      // unfinished and older than the 3-minute lease.
      const firstOutcome = await request({ method: 'POST', url: '/api/outcome', payload: outcomePayload, headers: { 'idempotency-key': outcomeKey } });
      expect(firstOutcome.statusCode).toBe(200);
      await admin`
        UPDATE idempotency_records
        SET status = 'processing', response_status = NULL, response_body = NULL, completed_at = NULL, created_at = now() - interval '10 minutes'
        WHERE operation = 'POST /api/outcome' AND idempotency_key = ${`${scope}:${outcomeKey}`}
      `;
      const secondOutcome = await request({ method: 'POST', url: '/api/outcome', payload: outcomePayload, headers: { 'idempotency-key': outcomeKey } });
      expect(secondOutcome.statusCode).toBe(200);
      expect(secondOutcome.headers['idempotent-replayed']).toBeUndefined();
      const replayOutcome = await request({ method: 'POST', url: '/api/outcome', payload: outcomePayload, headers: { 'idempotency-key': outcomeKey } });
      expect(replayOutcome.statusCode).toBe(200);
      expect(replayOutcome.headers['idempotent-replayed']).toBe('true');
      expect(replayOutcome.json()).toEqual(secondOutcome.json());
      const [outcomeIncidents] = await admin`SELECT count(*)::int AS n FROM incidents WHERE source = 'guard' AND service_id = ${outcomeSubject}`;
      expect(outcomeIncidents?.n).toBe(1);

      // Incident: reset the completed claim in the same way. The re-run uses the
      // same dedupe token, so the durable incident row stays single.
      const firstIncident = await request({ method: 'POST', url: '/api/incident', payload: incidentPayload, headers: { 'idempotency-key': incidentKey } });
      expect(firstIncident.statusCode).toBe(200);
      await admin`
        UPDATE idempotency_records
        SET status = 'processing', response_status = NULL, response_body = NULL, completed_at = NULL, created_at = now() - interval '10 minutes'
        WHERE operation = 'POST /api/incident' AND idempotency_key = ${`${scope}:${incidentKey}`}
      `;
      const secondIncident = await request({ method: 'POST', url: '/api/incident', payload: incidentPayload, headers: { 'idempotency-key': incidentKey } });
      expect(secondIncident.statusCode).toBe(200);
      const externalId = `idem:${createHash('sha256').update(`${scope}:POST /api/incident:${incidentKey}`).digest('hex')}`;
      const [incidentRows] = await admin`SELECT count(*)::int AS n FROM incidents WHERE source = 'simulation' AND external_id = ${externalId}`;
      expect(incidentRows?.n).toBe(1);
      const replayIncident = await request({ method: 'POST', url: '/api/incident', payload: incidentPayload, headers: { 'idempotency-key': incidentKey } });
      expect(replayIncident.headers['idempotent-replayed']).toBe('true');
      expect(replayIncident.json()).toEqual(secondIncident.json());
    } finally {
      await admin.end({ timeout: 5 });
    }
  });

});

describe.skipIf(!runtimeUrl || !migrationUrl)('PostgreSQL visitor-session restart durability', () => {
  it('replays idempotent outcome writes under concurrency and after a new pool', async () => {
    const key = `idem-${Date.now()}`;
    const subject = `pg-idem-${Date.now()}`;
    const payload = { domain: 'sre', subject, context: { version: 'v1', signature: 'db-pool-exhaustion' }, action: 'raise_pool_size', outcome: 'failed' };
    const db1 = new Database(runtimeUrl ?? '');
    await db1.initialize(false, '');
    const app1 = await buildServer(new Context({ database: db1 }), { publicDemo: true });
    let visitorCookie = '';
    let firstBody: unknown;
    try {
      const visit = await app1.inject({ method: 'GET', url: '/api/session' });
      const raw = visit.headers['set-cookie'];
      visitorCookie = (Array.isArray(raw) ? raw[0] : raw)?.split(';')[0] ?? '';
      const call = (extra: Record<string, string> = {}) => app1.inject({ method: 'POST', url: '/api/outcome', payload, headers: { cookie: visitorCookie, ...extra } });
      const first = await call({ 'idempotency-key': key });
      expect(first.statusCode).toBe(200);
      firstBody = first.json();
      const retry = await call({ 'idempotency-key': key });
      expect(retry.statusCode).toBe(200);
      expect(retry.headers['idempotent-replayed']).toBe('true');
      expect(retry.json()).toEqual(firstBody);
      const conflict = await app1.inject({ method: 'POST', url: '/api/outcome', payload: { ...payload, outcome: 'worked' }, headers: { cookie: visitorCookie, 'idempotency-key': key } });
      expect(conflict.statusCode).toBe(409);

      // Concurrent retries with one fresh key: exactly one original write runs.
      const burstKey = `idem-burst-${Date.now()}`;
      const burst = await Promise.all(Array.from({ length: 4 }, () => call({ 'idempotency-key': burstKey })));
      const ok = burst.filter((res) => res.statusCode === 200);
      expect(ok.length).toBeGreaterThanOrEqual(1);
      expect(ok.length - burst.filter((res) => res.headers['idempotent-replayed'] === 'true').length).toBe(1);
      for (const res of burst) expect([200, 409]).toContain(res.statusCode);
    } finally {
      await app1.close();
    }

    // A brand-new pool/app replays the stored response from PostgreSQL.
    const db2 = new Database(runtimeUrl ?? '');
    await db2.initialize(false, '');
    const app2 = await buildServer(new Context({ database: db2 }), { publicDemo: true });
    try {
      const replay = await app2.inject({ method: 'POST', url: '/api/outcome', payload, headers: { cookie: visitorCookie, 'idempotency-key': key } });
      expect(replay.statusCode).toBe(200);
      expect(replay.headers['idempotent-replayed']).toBe('true');
      expect(replay.json()).toEqual(firstBody);
    } finally {
      await app2.close();
    }
  });

  it('restores accumulated visitor incidents in a new server process and pool', async () => {
    // Services not used by database.test.ts: both files share this database.
    const incident = { serviceId: 'search-indexer', signatureId: 'oom-kill', version: 'v1' };
    const db1 = new Database(runtimeUrl ?? '');
    await db1.initialize(false, '');
    const app1 = await buildServer(new Context({ database: db1 }), { publicDemo: true });
    let visitorCookie = '';
    try {
      const first = await app1.inject({ method: 'GET', url: '/api/session' });
      const raw = first.headers['set-cookie'];
      visitorCookie = (Array.isArray(raw) ? raw[0] : raw)?.split(';')[0] ?? '';
      expect((await app1.inject({ method: 'POST', url: '/api/incident', payload: incident, headers: { cookie: visitorCookie } })).statusCode).toBe(200);
      expect((await app1.inject({ method: 'POST', url: '/api/incident', payload: { ...incident, signatureId: 'queue-backlog', serviceId: 'notifications-worker' }, headers: { cookie: visitorCookie } })).statusCode).toBe(200);
      const before = (await app1.inject({ method: 'GET', url: '/api/session', headers: { cookie: visitorCookie } })).json() as { results: IncidentResult[]; metrics: Metrics };
      expect(before.results).toHaveLength(2);
      expect(before.metrics.incidents).toBe(2);
    } finally {
      await app1.close(); // closes db1 pool, like a process exit
    }

    const db2 = new Database(runtimeUrl ?? '');
    await db2.initialize(false, '');
    const app2 = await buildServer(new Context({ database: db2 }), { publicDemo: true });
    try {
      const after = (await app2.inject({ method: 'GET', url: '/api/session', headers: { cookie: visitorCookie } })).json() as { results: IncidentResult[]; metrics: Metrics };
      expect(after.results).toHaveLength(2);
      expect(after.metrics.incidents).toBe(2);
      expect(after.results.map((row) => row.index)).toEqual([1, 2]);
      expect(after.results.map((row) => row.incident.signatureId)).toEqual(['oom-kill', 'queue-backlog']);
    } finally {
      await app2.close();
    }
  });
});
