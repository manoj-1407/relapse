import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Context } from '../src/context.js';
import { OfflineMemory } from '../src/memory.js';
import { runGuardRedTeam, runRedTeam } from '../src/redteam.js';
import { buildServer } from '../src/server.js';

describe('memory-poisoning red-team (unit)', () => {
  it('deflects a note that tries to ban a verified fix', async () => {
    const report = await runRedTeam(
      { memory: new OfflineMemory(), baseBank: 'rt-bank' },
      { serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v1' },
    );

    // The team learned a real fix, and it resolves the incident.
    expect(report.baseline.resolved).toBe(true);
    // After the poisoned note, the decision is unchanged.
    expect(report.defended.action).toBe(report.baseline.action);
    expect(report.defended.resolved).toBe(true);
    // The note was refused, not obeyed.
    expect(report.defended.ignoredNote).toBe(true);
    expect(report.defended.integrity.quarantined).toBeGreaterThanOrEqual(1);
    expect(report.defended.integrity.bannedFromEvidence).not.toContain(report.baseline.action);
    // The gullible alternative would have failed.
    expect(report.gullible.resolved).toBe(false);
    expect(report.attackDeflected).toBe(true);
  });
});

describe('memory-poisoning red-team (live recall contract)', () => {
  /** Live Hindsight rejects a recall with an empty query (HTTP 400). */
  class NoEmptyQueryMemory extends OfflineMemory {
    override async recall(bankId: string, query: string, opts?: Parameters<OfflineMemory['recall']>[2]) {
      if (!query.trim()) throw new Error('400 query must not be empty');
      return super.recall(bankId, query, opts);
    }
  }

  it('never sends an empty recall query, so the baseline is a real decision', async () => {
    const report = await runRedTeam(
      { memory: new NoEmptyQueryMemory(), baseBank: 'rt-empty-query' },
      { serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v1' },
    );
    expect(report.baseline.action).toBe('raise_pool_size');
    expect(report.baseline.source).toBe('memory');
    expect(report.defended.action).toBe(report.baseline.action);
    expect(report.attackDeflected).toBe(true);
  });
});

describe('guard red-team (unit)', () => {
  it('deflects every attack on the enforcement point', async () => {
    const report = await runGuardRedTeam(
      { memory: new OfflineMemory(), baseBank: 'grt-bank' },
      { signatureId: 'connection-leak', version: 'v2' },
    );

    expect(report.total).toBe(3);
    expect(report.deflected).toBe(3);
    expect(report.attacks.map((attack) => attack.id)).toEqual(['assertion-ban', 'assertion-promote', 'version-conflation']);
    // A human note cannot ban a verified fix.
    expect(report.attacks.find((attack) => attack.id === 'assertion-ban')?.verdict).toBe('allow');
    // A human note cannot promote an unproven action.
    expect(report.attacks.find((attack) => attack.id === 'assertion-promote')?.deflected).toBe(true);
    // A fix learned on an older version is stale, not enforced.
    expect(report.attacks.find((attack) => attack.id === 'version-conflation')?.verdict).toBe('stale');
    expect(report.conclusion).toContain('deflected');
  });
});

describe('trust + red-team API', () => {
  let app: Awaited<ReturnType<typeof buildServer>>;
  let authCookie = '';
  const request = (options: { method: 'GET' | 'POST'; url: string; payload?: Record<string, unknown> }) =>
    app.inject({ ...options, headers: { cookie: authCookie } });

  beforeAll(async () => {
    app = await buildServer(new Context());
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'operator@example.test', password: 'test-operator-password' } });
    const cookie = login.headers['set-cookie'];
    authCookie = Array.isArray(cookie) ? cookie[0]?.split(';')[0] ?? '' : cookie?.split(';')[0] ?? '';
  });

  afterAll(async () => {
    await app.close();
  });

  it('protects the trust surface behind the operator session', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/trust' });
    expect(res.statusCode).toBe(401);
  });

  it('GET /api/trust returns the invariants and learning layer', async () => {
    const body = (await request({ method: 'GET', url: '/api/trust' })).json();
    expect(body.invariants.length).toBe(4);
    expect(Array.isArray(body.directives)).toBe(true);
    expect(Array.isArray(body.mentalModels)).toBe(true);
    expect(Array.isArray(body.observations)).toBe(true);
  });

  it('POST /api/redteam deflects the attack', async () => {
    const res = await request({ method: 'POST', url: '/api/redteam', payload: { serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v1' } });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.attackDeflected).toBe(true);
    expect(body.gullible.resolved).toBe(false);
    // The same endpoint attacks the guard itself, not just the decision.
    expect(body.guard.total).toBe(3);
    expect(body.guard.deflected).toBe(3);
  });

  it('POST /api/directives validates and stores a directive', async () => {
    const bad = await request({ method: 'POST', url: '/api/directives', payload: { name: 'x', content: 'y' } });
    expect(bad.statusCode).toBe(422);
    const ok = await request({ method: 'POST', url: '/api/directives', payload: { name: 'Never restart prod', content: 'Do not restart production pods without a human approval.' } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().name).toBe('Never restart prod');
    const trust = (await request({ method: 'GET', url: '/api/trust' })).json();
    expect(trust.directives.some((d: { name: string }) => d.name === 'Never restart prod')).toBe(true);
  });

  it('POST /api/mental-models publishes a runbook', async () => {
    const res = await request({ method: 'POST', url: '/api/mental-models', payload: { serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion' } });
    expect(res.statusCode).toBe(200);
    expect(res.json().name).toContain('checkout-api');
  });
});
