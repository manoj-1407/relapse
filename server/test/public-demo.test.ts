import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Context } from '../src/context.js';
import { buildServer } from '../src/server.js';

const incident = { serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v1' };

describe('public demo mode', () => {
  let app: Awaited<ReturnType<typeof buildServer>>;
  let locked: Awaited<ReturnType<typeof buildServer>>;
  const root = new Context();
  const visit = async (cookie = '') => {
    const res = await app.inject({ method: 'GET', url: '/api/session', headers: { cookie } });
    const set = res.headers['set-cookie'];
    return (Array.isArray(set) ? set[0] : set)?.split(';')[0] ?? cookie;
  };
  const post = (cookie: string, url: string, payload: Record<string, unknown>) =>
    app.inject({ method: 'POST', url, payload, headers: { cookie } });
  const get = (cookie: string, url: string) => app.inject({ method: 'GET', url, headers: { cookie } });

  beforeAll(async () => {
    app = await buildServer(root, { publicDemo: true });
    locked = await buildServer(new Context(), { publicDemo: false });
  });
  afterAll(async () => {
    await app.close();
    await locked.close();
  });

  it('stays locked when public demo is off', async () => {
    expect((await locked.inject({ method: 'POST', url: '/api/incident', payload: incident })).statusCode).toBe(401);
  });

  it('lets visitors use protected endpoints without logging in', async () => {
    const a = await visit();
    expect(a).toMatch(/^relapse_visitor=[a-f0-9]{24}$/);
    expect((await post(a, '/api/incident', incident)).statusCode).toBe(200);
    expect((await get(a, '/api/graph')).statusCode).toBe(200);
    const session = (await get(a, '/api/auth/session')).json();
    expect(session).toMatchObject({ authenticated: true, publicDemo: true });
  });

  it('isolates memory, session and reset between visitors', async () => {
    const a = await visit();
    const b = await visit();
    expect(a).not.toBe(b);
    for (let i = 0; i < 3; i++) await post(a, '/api/incident', incident);
    const sa = (await get(a, '/api/session')).json();
    const sb = (await get(b, '/api/session')).json();
    expect(sa.results.length).toBe(3);
    expect(sb.results.length).toBe(0);
    const bankA = (await get(a, '/api/config')).json().bank;
    const bankB = (await get(b, '/api/config')).json().bank;
    expect(bankA).not.toBe(bankB);
    await post(b, '/api/postmortem', { serviceId: 'checkout-api', text: 'Visitor B private postmortem note about pools.' });
    expect(JSON.stringify((await get(a, '/api/memory')).json())).not.toContain('Visitor B private');
    await post(b, '/api/reset', {});
    expect((await get(a, '/api/session')).json().results.length).toBe(3);
    expect((await get(a, '/api/config')).json().bank).toBe(bankA);
    expect(root.session.results.length).toBe(0);
  });

  it('keeps visitors separate under concurrent requests', async () => {
    const jars = await Promise.all(Array.from({ length: 6 }, () => visit()));
    await Promise.all(jars.flatMap((jar, i) => Array.from({ length: i + 1 }, () => post(jar, '/api/incident', incident))));
    const counts = await Promise.all(jars.map(async (jar) => (await get(jar, '/api/session')).json().results.length));
    expect(counts).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('still rejects cross-origin writes', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/reset', payload: {}, headers: { origin: 'https://evil.example', host: 'relapse.example' } });
    expect(res.statusCode).toBe(403);
  });
});

// A separate server so these POSTs are not throttled by the 30/min per-IP write
// limit the earlier tests already push against.
describe('public demo resilience', () => {
  let app: Awaited<ReturnType<typeof buildServer>>;
  let cookie = '';
  const post = (url: string, payload: Record<string, unknown>) =>
    app.inject({ method: 'POST', url, payload, headers: { cookie } });
  const get = (url: string) => app.inject({ method: 'GET', url, headers: { cookie } });
  const incident = { serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v1' };

  beforeAll(async () => {
    app = await buildServer(new Context(), { publicDemo: true });
    const session = await app.inject({ method: 'GET', url: '/api/session' });
    const raw = session.headers['set-cookie'];
    cookie = (Array.isArray(raw) ? raw[0] : raw)?.split(';')[0] ?? '';
  });
  afterAll(async () => {
    await app.close();
  });

  it('resets only the caller when a visitor starts fresh', async () => {
    for (let i = 0; i < 2; i++) await post('/api/incident', incident);
    expect((await get('/api/session')).json().results.length).toBe(2);
    const fresh = await post('/api/demo/fresh', {});
    expect(fresh.statusCode).toBe(200);
    expect(fresh.json()).toMatchObject({ ok: true, reset: true });
    expect((await get('/api/session')).json().results.length).toBe(0);
  });

  it('refuses writes when the RELAPSE_READONLY kill-switch is on', async () => {
    process.env.RELAPSE_READONLY = '1';
    const ro = await buildServer(new Context(), { publicDemo: true });
    try {
      const session = await ro.inject({ method: 'GET', url: '/api/session' });
      const raw = session.headers['set-cookie'];
      const visitor = (Array.isArray(raw) ? raw[0] : raw)?.split(';')[0] ?? '';
      const write = await ro.inject({ method: 'POST', url: '/api/incident', payload: incident, headers: { cookie: visitor } });
      expect(write.statusCode).toBe(503);
      expect(write.json().error).toContain('read-only');
      const read = await ro.inject({ method: 'GET', url: '/api/config', headers: { cookie: visitor } });
      expect(read.statusCode).toBe(200);
      expect(read.json().readonly).toBe(true);
    } finally {
      await ro.close();
      delete process.env.RELAPSE_READONLY;
    }
  });
});
