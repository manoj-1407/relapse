import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { Relapse } from '../src/agent.js';
import { Database } from '../src/database.js';
import { Ledger } from '../src/ledger.js';
import type { MemoryBackend } from '../src/memory.js';
import type { Decision, Incident } from '../src/types.js';
import { emptyMetrics } from '../src/metrics.js';

const here = dirname(fileURLToPath(import.meta.url));

const runtimeUrl = process.env.TEST_DATABASE_URL;
const migrationUrl = process.env.TEST_MIGRATION_DATABASE_URL;

describe.skipIf(!runtimeUrl || !migrationUrl)('PostgreSQL runtime repository', () => {
  const database = new Database(runtimeUrl ?? '');

  beforeAll(async () => {
    await database.initialize(true, migrationUrl ?? '');
  });

  afterAll(async () => {
    await database.close();
  });

  it('applies migrations idempotently and seeds the demo tenant', async () => {
    await Database.migrate(migrationUrl ?? '');
    expect(await database.ping()).toBe(true);
  });

  it('rejects the privileged migration connection as a runtime connection', async () => {
    const privileged = new Database(migrationUrl ?? '');
    try {
      await expect(privileged.initialize(false, '')).rejects.toThrow('DATABASE_URL must use a non-owner, non-superuser role without BYPASSRLS.');
    } finally {
      await privileged.close();
    }
  });

  it('persists verified outcomes and reads exact service history', async () => {
    const incident: Incident = {
      serviceId: 'checkout-api',
      signatureId: 'db-pool-exhaustion',
      version: 'v1',
      symptom: 'Database connection pool exhausted',
    };
    const decision: Decision = {
      incident,
      action: 'restart_pods',
      reason: 'Test outcome',
      source: 'policy',
      confidence: 0.9,
      banned: [],
      proven: [],
      stale: [],
      transfer: [],
      recalled: [],
      notes: [],
      observations: [],
      assertions: [],
      integrity: { trustOrder: ['verified', 'observation', 'assertion'], claims: 0, quarantined: 0, overrode: false, bannedFromEvidence: [], refusedFromAssertion: [] },
      tokens: 0,
      latencyMs: 2,
      memoryUsed: true,
      trace: [],
    };

    await database.persistOutcome(incident, decision, 'failed');
    await database.persistOutcome(incident, { ...decision, action: 'increase_pool' }, 'worked');

    const crossIncident = { ...incident, serviceId: 'payments-gateway' };
    await database.persistOutcome(crossIncident, { ...decision, incident: crossIncident, action: 'raise_pool_size' }, 'worked');

    const outcomes = await database.listOutcomes(incident.serviceId, incident.signatureId);
    expect(outcomes.length).toBeGreaterThanOrEqual(2);
    expect(outcomes.some((row) => row.action === 'restart_pods' && row.outcome === 'failed')).toBe(true);
    expect(outcomes.some((row) => row.action === 'increase_pool' && row.outcome === 'worked')).toBe(true);
    const crossService = await database.listCrossServiceOutcomes(incident.signatureId, incident.serviceId);
    expect(crossService.some((row) => row.serviceId === 'payments-gateway' && row.action === 'raise_pool_size' && row.outcome === 'worked')).toBe(true);

    const memory: MemoryBackend = {
      kind: 'hindsight',
      online: true,
      probe: async () => null,
      ensureBank: async () => {},
      retain: async () => {},
      recall: async () => { throw new Error('Simulated Hindsight outage'); },
      reflect: async () => ({ text: '', basedOn: [] }),
      list: async () => [],
      observations: async () => [],
      directives: async () => [],
      defineDirective: async (_bank, input) => ({ id: 'dir', name: input.name, content: input.content, priority: input.priority ?? 0, active: true, tags: input.tags ?? [] }),
      mentalModels: async () => [],
      publishMentalModel: async (_bank, input) => ({ id: 'model', name: input.name, sourceQuery: input.sourceQuery, content: '', stale: false }),
      readMentalModel: async () => null,
      refreshMentalModel: async () => null,
    };
    const agent = new Relapse({ bank: 'test-bank', memory, ledger: new Ledger(), database });
    const transferred = await agent.decide(incident, { useMemory: true });
    expect(transferred.source).toBe('transfer');
    expect(transferred.action).toBe('raise_pool_size');
  });

  it('imports Hindsight history idempotently before switching exact reads to PostgreSQL', async () => {
    const row = {
      text: 'On checkout-api v3, for \'db-pool-exhaustion\', the action raise_pool_size worked.',
      kind: 'outcome' as const,
      serviceId: 'checkout-api',
      signatureId: 'db-pool-exhaustion',
      version: 'v3',
      action: 'raise_pool_size',
      outcome: 'worked' as const,
      at: '2026-12-01T00:00:00.000Z',
    };
    const imported = await database.importOutcomes('test-bank', [row, row]);
    expect(imported).toBe(1);
    expect(await database.importOutcomes('test-bank', [row])).toBe(0);
    const outcomes = await database.listOutcomes('checkout-api', 'db-pool-exhaustion');
    expect(outcomes.filter((item) => item.version === 'v3' && item.action === 'raise_pool_size' && item.outcome === 'worked')).toHaveLength(1);
    expect(await database.isBackfillComplete('test-bank')).toBe(false);
    await database.markBackfillComplete('test-bank', { scanned: 2, imported });
    expect(await database.isBackfillComplete('test-bank')).toBe(true);
  });

  it('restores the interactive session after a process restart', async () => {
    await database.persistSession({ results: [], metrics: emptyMetrics(), failedActions: ['checkout-api:db-pool-exhaustion:v1:restart_pods'], index: 7 });
    const restored = await database.loadSession();
    expect(restored?.index).toBe(7);
    expect(restored?.failedActions).toContain('checkout-api:db-pool-exhaustion:v1:restart_pods');
    expect(restored?.metrics.incidents).toBe(0);
  });

  it('applies migration 005, rolls it back cleanly, and re-applies it', async () => {
    const admin = postgres(migrationUrl ?? '', { max: 1, prepare: false });
    try {
      const columnsBefore = await admin`SELECT column_name FROM information_schema.columns WHERE table_name = 'approvals'`;
      expect(columnsBefore.some((row) => row.column_name === 'scope_key')).toBe(true);

      const rollback = await readFile(resolve(here, '..', 'migrations', 'rollback', '005_durable_approvals.sql'), 'utf8');
      await admin.begin(async (tx) => {
        await tx.unsafe(rollback);
      });
      const columnsAfterRollback = await admin`SELECT column_name FROM information_schema.columns WHERE table_name = 'approvals'`;
      expect(columnsAfterRollback.some((row) => row.column_name === 'scope_key')).toBe(false);
      const applied = await admin`SELECT version FROM schema_migrations WHERE version = 5`;
      expect(applied).toHaveLength(0);

      // Re-applying migrations restores the current shape.
      await Database.migrate(migrationUrl ?? '');
      const columnsReapplied = await admin`SELECT column_name FROM information_schema.columns WHERE table_name = 'approvals'`;
      expect(columnsReapplied.some((row) => row.column_name === 'scope_key')).toBe(true);
      const reapplied = await admin`SELECT version FROM schema_migrations WHERE version = 5`;
      expect(reapplied).toHaveLength(1);
    } finally {
      await admin.end({ timeout: 5 });
    }
  });

  it('keeps per-visitor session keys isolated and clears only the requested key', async () => {
    const id = Date.now();
    const a = `visitor:test-a-${id}`;
    const b = `visitor:test-b-${id}`;
    await database.persistSession({ results: [], metrics: emptyMetrics(), failedActions: [], index: 2 }, a);
    await database.persistSession({ results: [], metrics: emptyMetrics(), failedActions: [], index: 5 }, b);
    expect((await database.loadSession(a))?.index).toBe(2);
    expect((await database.loadSession(b))?.index).toBe(5);
    await database.clearSession(a);
    expect(await database.loadSession(a)).toBeNull();
    expect((await database.loadSession(b))?.index).toBe(5);
    await database.clearSession(b);
  });
});
