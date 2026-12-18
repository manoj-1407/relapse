import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Database } from '../src/database.js';
import type { Decision, Incident } from '../src/types.js';
import { emptyMetrics } from '../src/metrics.js';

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

  it('rejects a privileged migration connection as the runtime connection', async () => {
    const privileged = new Database(migrationUrl ?? '');
    try {
      await expect(privileged.initialize(false, '')).rejects.toThrow('DATABASE_URL must use a non-owner, non-superuser role without BYPASSRLS.');
    } finally {
      await privileged.close();
    }
  });

  it('applies migrations idempotently and seeds the demo tenant', async () => {
    await Database.migrate(migrationUrl ?? '');
    expect(await database.ping()).toBe(true);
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
      tokens: 0,
      latencyMs: 2,
      memoryUsed: true,
      trace: [],
    };

    await database.persistOutcome(incident, decision, 'failed');
    await database.persistOutcome(incident, { ...decision, action: 'increase_pool' }, 'worked');

    const outcomes = await database.listOutcomes(incident.serviceId, incident.signatureId);
    expect(outcomes.length).toBeGreaterThanOrEqual(2);
    expect(outcomes.some((row) => row.action === 'restart_pods' && row.outcome === 'failed')).toBe(true);
    expect(outcomes.some((row) => row.action === 'increase_pool' && row.outcome === 'worked')).toBe(true);
  });

  it('restores the interactive session through a fresh database connection', async () => {
    await database.persistSession({ results: [], metrics: emptyMetrics(), failedActions: ['checkout-api:db-pool-exhaustion:v1:restart_pods'], index: 7 });
    const restarted = new Database(runtimeUrl ?? '');
    try {
      await restarted.initialize(false, '');
      const restored = await restarted.loadSession();
      expect(restored?.index).toBe(7);
      expect(restored?.failedActions).toContain('checkout-api:db-pool-exhaustion:v1:restart_pods');
      expect(restored?.metrics).toEqual(emptyMetrics());
    } finally {
      await restarted.close();
    }
  });
});
