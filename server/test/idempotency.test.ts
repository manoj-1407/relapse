import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Context } from '../src/context.js';
import { buildServer } from '../src/server.js';

const incident = { serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v1' };
const outcome = {
  domain: 'sre' as const,
  subject: 'checkout-api',
  context: { version: 'v3', signature: 'db-pool-exhaustion' },
  action: 'raise_pool_size',
  outcome: 'failed' as const,
};

/**
 * Idempotency keys separate an accidental HTTP retry from an intentional
 * repeated submission. A retry with the same key returns the first response;
 * a request without a key still creates a new record every time.
 */
describe('Idempotency-Key on incident and outcome writes', () => {
  let app: Awaited<ReturnType<typeof buildServer>>;
  let root: Context;
  let cookie = '';

  const post = (url: string, payload: Record<string, unknown>, headers: Record<string, string> = {}) =>
    app.inject({ method: 'POST', url, payload, headers: { cookie, ...headers } });

  beforeAll(async () => {
    root = new Context();
    app = await buildServer(root);
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'operator@example.test', password: 'test-operator-password' } });
    expect(login.statusCode).toBe(200);
    const raw = login.headers['set-cookie'];
    cookie = (Array.isArray(raw) ? raw[0] : raw)?.split(';')[0] ?? '';
  });
  afterAll(async () => {
    await app.close();
  });

  it('replays an incident retry with the same key without creating a second incident', async () => {
    const key = 'incident-retry-key-0001';
    const first = await post('/api/incident', incident, { 'idempotency-key': key });
    expect(first.statusCode).toBe(200);
    expect(first.headers['idempotent-replayed']).toBeUndefined();
    expect(root.session.metrics.incidents).toBe(1);

    const retry = await post('/api/incident', incident, { 'idempotency-key': key });
    expect(retry.statusCode).toBe(200);
    expect(retry.headers['idempotent-replayed']).toBe('true');
    expect(retry.json()).toEqual(first.json());
    expect(root.session.metrics.incidents).toBe(1);
  });

  it('rejects a reused key with a different incident body', async () => {
    const res = await post('/api/incident', { ...incident, version: 'v2' }, { 'idempotency-key': 'incident-retry-key-0001' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'Idempotency-Key was already used for a different request' });
    expect(root.session.metrics.incidents).toBe(1);
  });

  it('still records intentional repeated incidents when no key is sent', async () => {
    const a = await post('/api/incident', incident);
    const b = await post('/api/incident', incident);
    expect(a.statusCode).toBe(200);
    expect(b.statusCode).toBe(200);
    expect(a.headers['idempotent-replayed']).toBeUndefined();
    expect(root.session.metrics.incidents).toBe(3);
  });

  it('rejects a malformed idempotency key', async () => {
    const res = await post('/api/incident', incident, { 'idempotency-key': 'short' });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ error: expect.stringContaining('Idempotency-Key') });
  });

  it('replays an outcome retry with the same key and keeps the ledger row count stable', async () => {
    const key = 'outcome-retry-key-0001';
    const before = root.ledger.size;
    const first = await post('/api/outcome', outcome, { 'idempotency-key': key });
    expect(first.statusCode).toBe(200);
    expect(root.ledger.size).toBe(before + 1);

    const retry = await post('/api/outcome', outcome, { 'idempotency-key': key });
    expect(retry.statusCode).toBe(200);
    expect(retry.headers['idempotent-replayed']).toBe('true');
    expect(retry.json()).toEqual(first.json());
    expect(root.ledger.size).toBe(before + 1);

    const conflict = await post('/api/outcome', { ...outcome, outcome: 'worked' }, { 'idempotency-key': key });
    expect(conflict.statusCode).toBe(409);
    expect(root.ledger.size).toBe(before + 1);
  });

  it('isolates keys per visitor in public demo mode', async () => {
    const demoRoot = new Context();
    const demo = await buildServer(demoRoot, { publicDemo: true });
    try {
      const visit = async () => {
        const res = await demo.inject({ method: 'GET', url: '/api/session' });
        const raw = res.headers['set-cookie'];
        return (Array.isArray(raw) ? raw[0] : raw)?.split(';')[0] ?? '';
      };
      const a = await visit();
      const b = await visit();
      const key = 'shared-visitor-key-0001';
      const fromA = await demo.inject({ method: 'POST', url: '/api/outcome', payload: outcome, headers: { cookie: a, 'idempotency-key': key } });
      const fromB = await demo.inject({ method: 'POST', url: '/api/outcome', payload: outcome, headers: { cookie: b, 'idempotency-key': key } });
      expect(fromA.statusCode).toBe(200);
      expect(fromB.statusCode).toBe(200);
      // The second visitor's request ran on its own scope; it is not a replay of A.
      expect(fromB.headers['idempotent-replayed']).toBeUndefined();

      const replayA = await demo.inject({ method: 'POST', url: '/api/outcome', payload: outcome, headers: { cookie: a, 'idempotency-key': key } });
      expect(replayA.headers['idempotent-replayed']).toBe('true');
      const replayB = await demo.inject({ method: 'POST', url: '/api/outcome', payload: outcome, headers: { cookie: b, 'idempotency-key': key } });
      expect(replayB.headers['idempotent-replayed']).toBe('true');
    } finally {
      await demo.close();
    }
  });
});
