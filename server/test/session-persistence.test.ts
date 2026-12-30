import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Context } from '../src/context.js';
import type { Database } from '../src/database.js';
import type { IncidentResult, Metrics } from '../src/types.js';
import { buildServer } from '../src/server.js';

const poolIncident = { serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v1' };
const certIncident = { serviceId: 'auth-service', signatureId: 'cert-expiry', version: 'v1' };

/**
 * In-memory stand-in for the PostgreSQL runtime repository. It implements only
 * the methods the server calls on the interactive-session path plus the exact
 * outcome reads the offline agent makes when `database.ready` is true.
 */
function fakeDatabase(store = new Map<string, { results: IncidentResult[]; metrics: Metrics; failedActions: string[]; index: number }>()) {
  const calls: { method: string; key?: string }[] = [];
  const db = {
    ready: true,
    error: null as string | null,
    store,
    calls,
    async loadSession(key = 'public-demo') {
      calls.push({ method: 'loadSession', key });
      const row = store.get(key);
      return row ? JSON.parse(JSON.stringify(row)) : null;
    },
    async persistSession(state: { results: IncidentResult[]; metrics: Metrics; failedActions: string[]; index: number }, key = 'public-demo') {
      calls.push({ method: 'persistSession', key });
      store.set(key, JSON.parse(JSON.stringify(state)));
    },
    async clearSession(key = 'public-demo') {
      calls.push({ method: 'clearSession', key });
      store.delete(key);
    },
    async listOutcomes() { return []; },
    async listCrossServiceOutcomes() { return []; },
    async persistOutcome() {},
    async ping() { return true; },
    async close() {},
  };
  return db;
}

describe('visitor session accumulation', () => {
  let app: Awaited<ReturnType<typeof buildServer>>;
  const jars: string[] = [];
  const newVisitor = async () => {
    const res = await app.inject({ method: 'GET', url: '/api/session' });
    const raw = res.headers['set-cookie'];
    const cookie = (Array.isArray(raw) ? raw[0] : raw)?.split(';')[0] ?? '';
    jars.push(cookie);
    return cookie;
  };
  const post = (cookie: string, url: string, payload: Record<string, unknown>) =>
    app.inject({ method: 'POST', url, payload, headers: { cookie } });
  const get = (cookie: string, url: string) => app.inject({ method: 'GET', url, headers: { cookie } });

  beforeAll(async () => {
    app = await buildServer(new Context(), { publicDemo: true });
  });
  afterAll(async () => {
    await app.close();
  });

  it('records two incidents with the same cookie as two results and two incidents', async () => {
    const cookie = await newVisitor();
    expect((await post(cookie, '/api/incident', poolIncident)).statusCode).toBe(200);
    expect((await post(cookie, '/api/incident', certIncident)).statusCode).toBe(200);
    const session = (await get(cookie, '/api/session')).json() as { results: IncidentResult[]; metrics: Metrics };
    expect(session.results).toHaveLength(2);
    expect(session.metrics.incidents).toBe(2);
    expect(session.results.map((r) => r.incident.signatureId)).toEqual(['db-pool-exhaustion', 'cert-expiry']);
    expect(session.results.map((r) => r.index)).toEqual([1, 2]);
  });

  it('keeps both records for two identical incidents (no implicit deduplication)', async () => {
    const cookie = await newVisitor();
    await post(cookie, '/api/incident', poolIncident);
    await post(cookie, '/api/incident', poolIncident);
    const session = (await get(cookie, '/api/session')).json() as { results: IncidentResult[]; metrics: Metrics };
    expect(session.results).toHaveLength(2);
    expect(session.metrics.incidents).toBe(2);
    expect(session.results.map((r) => r.index)).toEqual([1, 2]);
  });

  it('assigns unique ordered indices to concurrent submissions from one visitor', async () => {
    const cookie = await newVisitor();
    const responses = await Promise.all(
      Array.from({ length: 6 }, () => post(cookie, '/api/incident', poolIncident)),
    );
    for (const res of responses) expect(res.statusCode).toBe(200);
    const session = (await get(cookie, '/api/session')).json() as { results: IncidentResult[]; metrics: Metrics };
    expect(session.results).toHaveLength(6);
    expect(session.metrics.incidents).toBe(6);
    expect(session.results.map((r) => r.index).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('keeps different visitors isolated while both accumulate', async () => {
    const a = await newVisitor();
    const b = await newVisitor();
    await post(a, '/api/incident', poolIncident);
    await post(a, '/api/incident', certIncident);
    await post(b, '/api/incident', poolIncident);
    const sa = (await get(a, '/api/session')).json() as { results: IncidentResult[]; metrics: Metrics };
    const sb = (await get(b, '/api/session')).json() as { results: IncidentResult[]; metrics: Metrics };
    expect(sa.results).toHaveLength(2);
    expect(sb.results).toHaveLength(1);
    expect(sb.results.map((r) => r.incident.signatureId)).toEqual(['db-pool-exhaustion']);
  });
});

describe('durable visitor sessions across a process restart', () => {
  it('persists by visitor key and restores the history in a fresh server instance', async () => {
    const store = new Map<string, { results: IncidentResult[]; metrics: Metrics; failedActions: string[]; index: number }>();
    const first = fakeDatabase(store);
    const app1 = await buildServer(new Context({ database: first as unknown as Database }), { publicDemo: true });
    let cookie = '';
    try {
      const res = await app1.inject({ method: 'GET', url: '/api/session' });
      const raw = res.headers['set-cookie'];
      cookie = (Array.isArray(raw) ? raw[0] : raw)?.split(';')[0] ?? '';
      const visitorId = cookie.replace('relapse_visitor=', '');
      const incident = await app1.inject({ method: 'POST', url: '/api/incident', payload: poolIncident, headers: { cookie } });
      expect(incident.statusCode).toBe(200);
      expect(store.has(`visitor:${visitorId}`)).toBe(true);
      expect(store.get(`visitor:${visitorId}`)?.results).toHaveLength(1);
      expect(first.calls.some((c) => c.method === 'persistSession' && c.key === `visitor:${visitorId}`)).toBe(true);
    } finally {
      await app1.close();
    }

    // A new process: fresh Context, fresh pool, same database store and cookie.
    const second = fakeDatabase(store);
    const app2 = await buildServer(new Context({ database: second as unknown as Database }), { publicDemo: true });
    try {
      const restored = (await app2.inject({ method: 'GET', url: '/api/session', headers: { cookie } })).json() as { results: IncidentResult[]; metrics: Metrics };
      expect(restored.results).toHaveLength(1);
      expect(restored.metrics.incidents).toBe(1);
      await app2.inject({ method: 'POST', url: '/api/incident', payload: certIncident, headers: { cookie } });
      const after = (await app2.inject({ method: 'GET', url: '/api/session', headers: { cookie } })).json() as { results: IncidentResult[]; metrics: Metrics };
      expect(after.results).toHaveLength(2);
      expect(after.metrics.incidents).toBe(2);
      expect(after.results.map((r) => r.index)).toEqual([1, 2]);
    } finally {
      await app2.close();
    }
  });

  it('clears the persisted session when one visitor starts fresh', async () => {
    const store = new Map<string, { results: IncidentResult[]; metrics: Metrics; failedActions: string[]; index: number }>();
    const db = fakeDatabase(store);
    const app = await buildServer(new Context({ database: db as unknown as Database }), { publicDemo: true });
    try {
      const res = await app.inject({ method: 'GET', url: '/api/session' });
      const raw = res.headers['set-cookie'];
      const cookie = (Array.isArray(raw) ? raw[0] : raw)?.split(';')[0] ?? '';
      const visitorId = cookie.replace('relapse_visitor=', '');
      await app.inject({ method: 'POST', url: '/api/incident', payload: poolIncident, headers: { cookie } });
      expect(store.has(`visitor:${visitorId}`)).toBe(true);
      const fresh = await app.inject({ method: 'POST', url: '/api/demo/fresh', payload: {}, headers: { cookie } });
      expect(fresh.json()).toMatchObject({ ok: true, reset: true });
      expect(store.has(`visitor:${visitorId}`)).toBe(false);
      const session = (await app.inject({ method: 'GET', url: '/api/session', headers: { cookie } })).json() as { results: IncidentResult[] };
      expect(session.results).toHaveLength(0);
    } finally {
      await app.close();
    }
  });
});
