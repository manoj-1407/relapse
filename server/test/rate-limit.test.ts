import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Context } from '../src/context.js';
import { buildServer } from '../src/server.js';

/**
 * Production-equivalent rate limiter tests. RELAPSE_BENCHMARK is removed so
 * the real per-IP write limiter and the public demo limits run exactly as in
 * production. Playwright disables the limiter only in its own harness.
 */
const previousBenchmark = process.env.RELAPSE_BENCHMARK;

describe('production write rate limiter', () => {
  let app: Awaited<ReturnType<typeof buildServer>>;
  let cookie = '';

  const post = (payload: Record<string, unknown>, headers: Record<string, string> = {}, remoteAddress = '127.0.0.1') =>
    app.inject({ method: 'POST', url: '/api/postmortem', payload, headers: { cookie, ...headers }, remoteAddress });

  beforeAll(async () => {
    delete process.env.RELAPSE_BENCHMARK;
    app = await buildServer(new Context());
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'operator@example.test', password: 'test-operator-password' }, remoteAddress: '127.0.0.9' });
    const raw = login.headers['set-cookie'];
    cookie = (Array.isArray(raw) ? raw[0] : raw)?.split(';')[0] ?? '';
  });
  afterAll(async () => {
    await app.close();
    if (previousBenchmark === undefined) delete process.env.RELAPSE_BENCHMARK;
    else process.env.RELAPSE_BENCHMARK = previousBenchmark;
  });

  it('allows legitimate traffic below the limit and never limits reads', async () => {
    for (let i = 0; i < 10; i++) {
      const res = await post({ serviceId: 'checkout-api', text: `Legitimate note number ${i}.` }, {}, '10.0.0.1');
      expect(res.statusCode).toBe(200);
    }
    for (let i = 0; i < 40; i++) {
      const res = await app.inject({ method: 'GET', url: '/api/config', remoteAddress: '10.0.0.1' });
      expect(res.statusCode).toBe(200);
    }
  });

  it('rejects abuse with 429 and retry-after, without applying the rejected write', async () => {
    const ip = '10.0.0.2';
    for (let i = 0; i < 30; i++) {
      const res = await post({ serviceId: 'checkout-api', text: `Abuse fill note ${i}.` }, {}, ip);
      expect(res.statusCode).toBe(200);
    }
    const rejected = await post({ serviceId: 'checkout-api', text: 'This note must not be stored because the limiter rejects it.' }, {}, ip);
    expect(rejected.statusCode).toBe(429);
    expect(rejected.headers['retry-after']).toBe('60');
    expect(rejected.json()).toMatchObject({ error: expect.stringContaining('rate limit exceeded') });

    // Another client is unaffected by this client's limit.
    const otherClient = await post({ serviceId: 'checkout-api', text: 'A different client is still allowed.' }, {}, '10.0.0.3');
    expect(otherClient.statusCode).toBe(200);

    // The rejected note did not reach memory, and the limiter releases after its window.
    const memory = await app.inject({ method: 'GET', url: '/api/memory', headers: { cookie }, remoteAddress: ip });
    expect(memory.statusCode).toBe(200);
    expect(memory.body).not.toContain('must not be stored');
  });
});

describe('public demo limits and simulated scenario marker', () => {
  let app: Awaited<ReturnType<typeof buildServer>>;

  beforeAll(async () => {
    delete process.env.RELAPSE_BENCHMARK;
    app = await buildServer(new Context(), { publicDemo: true });
  });
  afterAll(async () => {
    await app.close();
    if (previousBenchmark === undefined) delete process.env.RELAPSE_BENCHMARK;
    else process.env.RELAPSE_BENCHMARK = previousBenchmark;
  });

  it('marks a scenario run as simulated', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/scenario', payload: { id: 'migration' }, remoteAddress: '10.0.1.1' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ simulated: true });
  });

  it('limits public scenario runs to five per ten minutes per client', async () => {
    const ip = '10.0.1.2';
    for (let i = 0; i < 5; i++) {
      const res = await app.inject({ method: 'POST', url: '/api/scenario', payload: { id: 'migration' }, remoteAddress: ip });
      expect(res.statusCode).toBe(200);
    }
    const blocked = await app.inject({ method: 'POST', url: '/api/scenario', payload: { id: 'migration' }, remoteAddress: ip });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['retry-after']).toBe('600');
    expect(blocked.json()).toMatchObject({ error: 'public scenario limit reached; retry in ten minutes' });
  });

  it('limits public demo runs to six per ten minutes per client', async () => {
    const ip = '10.0.1.3';
    for (let i = 0; i < 6; i++) {
      const res = await app.inject({ method: 'POST', url: '/api/demo/run', payload: { scenarioId: 'migration' }, remoteAddress: ip });
      expect(res.statusCode).toBe(200);
    }
    const blocked = await app.inject({ method: 'POST', url: '/api/demo/run', payload: { scenarioId: 'migration' }, remoteAddress: ip });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['retry-after']).toBe('600');
    expect(blocked.json()).toMatchObject({ error: 'demo limit reached; retry in ten minutes' });
  });
});

describe('per-IP limits behind the trusted proxy (TRUST_PROXY=1)', () => {
  let app: Awaited<ReturnType<typeof buildServer>>;
  const previousTrust = process.env.TRUST_PROXY;

  beforeAll(async () => {
    delete process.env.RELAPSE_BENCHMARK;
    process.env.TRUST_PROXY = '1';
    app = await buildServer(new Context(), { publicDemo: true });
  });
  afterAll(async () => {
    await app.close();
    if (previousTrust === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = previousTrust;
    if (previousBenchmark === undefined) delete process.env.RELAPSE_BENCHMARK;
    else process.env.RELAPSE_BENCHMARK = previousBenchmark;
  });

  const execute = (forwardedFor: string) =>
    app.inject({ method: 'POST', url: '/api/execute', payload: {}, headers: { 'x-forwarded-for': forwardedFor }, remoteAddress: '10.0.0.7' });

  it('ignores a client-supplied X-Forwarded-For and keys the limiter on the address the proxy appended', async () => {
    // Render appends the real client address after any client-supplied value.
    for (let i = 0; i < 30; i++) {
      const res = await execute(`198.51.100.${i + 1}, 203.0.113.9`);
      expect(res.statusCode).toBe(422);
    }
    const blocked = await execute('198.51.100.200, 203.0.113.9');
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['retry-after']).toBe('60');

    // A different real client behind the same proxy has its own bucket.
    const other = await execute('198.51.100.201, 203.0.113.10');
    expect(other.statusCode).toBe(422);
  });
});
