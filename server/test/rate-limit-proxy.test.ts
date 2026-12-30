import { afterEach, describe, expect, it } from 'vitest';
import { Context } from '../src/context.js';
import { buildServer } from '../src/server.js';

/**
 * Spoof-resistance tests for the production write limiter (TRUST_PROXY=1).
 * The limiter runs before the auth gate, so POST /api/execute with an empty
 * body is a harmless probe: it writes nothing and returns 401 when it is not
 * limited, 422 if the body check runs first, and 429 when limited.
 */
const previousBenchmark = process.env.RELAPSE_BENCHMARK;
const previousTrustProxy = process.env.TRUST_PROXY;

type App = Awaited<ReturnType<typeof buildServer>>;

const post = (app: App, headers: Record<string, string> = {}, remoteAddress = '10.1.0.1') =>
  app.inject({ method: 'POST', url: '/api/execute', payload: {}, headers, remoteAddress });

const withApp = async (trustProxy: string | undefined, fn: (app: App) => Promise<void>) => {
  delete process.env.RELAPSE_BENCHMARK;
  if (trustProxy === undefined) delete process.env.TRUST_PROXY;
  else process.env.TRUST_PROXY = trustProxy;
  const app = await buildServer(new Context());
  try {
    await fn(app);
  } finally {
    await app.close();
  }
};

afterEach(() => {
  if (previousBenchmark === undefined) delete process.env.RELAPSE_BENCHMARK;
  else process.env.RELAPSE_BENCHMARK = previousBenchmark;
  if (previousTrustProxy === undefined) delete process.env.TRUST_PROXY;
  else process.env.TRUST_PROXY = previousTrustProxy;
});

describe('write limiter with TRUST_PROXY=1', () => {
  it('uses the proxy-appended right-most entry and allows normal clients below the limit', async () => {
    await withApp('1', async (app) => {
      for (let i = 0; i < 10; i++) {
        const res = await post(app, { 'x-forwarded-for': '203.0.113.5' }, '10.1.0.1');
        expect(res.statusCode).not.toBe(429);
      }
    });
  });

  it('blocks rotating client-supplied X-Forwarded-For values', async () => {
    await withApp('1', async (app) => {
      for (let i = 0; i < 30; i++) {
        const res = await post(app, { 'x-forwarded-for': `203.0.113.${i + 1}, 198.51.100.7` }, '10.1.0.1');
        expect(res.statusCode).not.toBe(429);
      }
      const blocked = await post(app, { 'x-forwarded-for': '203.0.113.200, 198.51.100.7' }, '10.1.0.1');
      expect(blocked.statusCode).toBe(429);
      expect(blocked.headers['retry-after']).toBe('60');
    });
  });

  it('blocks a fixed spoofed header and keeps other clients independent', async () => {
    await withApp('1', async (app) => {
      for (let i = 0; i < 30; i++) {
        const res = await post(app, { 'x-forwarded-for': '198.51.100.8' }, '10.1.0.2');
        expect(res.statusCode).not.toBe(429);
      }
      const blocked = await post(app, { 'x-forwarded-for': '198.51.100.8' }, '10.1.0.2');
      expect(blocked.statusCode).toBe(429);
      const other = await post(app, { 'x-forwarded-for': '198.51.100.9' }, '10.1.0.2');
      expect(other.statusCode).not.toBe(429);
    });
  });

  it('keeps counting across fresh connections from the same client', async () => {
    await withApp('1', async (app) => {
      for (let i = 0; i < 30; i++) {
        const res = await post(app, { 'x-forwarded-for': '198.51.100.10' }, `10.2.0.${i + 1}`);
        expect(res.statusCode).not.toBe(429);
      }
      const blocked = await post(app, { 'x-forwarded-for': '198.51.100.10' }, '10.2.0.99');
      expect(blocked.statusCode).toBe(429);
    });
  });

  it('keys on the client entry before the Cloudflare and Render hops', async () => {
    await withApp('1', async (app) => {
      // Production chain: client-supplied entries, real client, Cloudflare edge, Render internal.
      for (let i = 0; i < 30; i++) {
        const res = await post(app, { 'x-forwarded-for': `203.0.113.${i + 1}, 198.51.100.7, 104.22.160.${i + 1}, 10.25.${i + 1}.91` }, `10.7.0.${i + 1}`);
        expect(res.statusCode).not.toBe(429);
      }
      const blocked = await post(app, { 'x-forwarded-for': '203.0.113.250, 198.51.100.7, 104.22.160.250, 10.25.250.91' }, '10.7.0.1');
      expect(blocked.statusCode).toBe(429);
    });
  });

  it('ignores a Cloudflare-looking entry supplied by the client', async () => {
    await withApp('1', async (app) => {
      for (let i = 0; i < 30; i++) {
        const res = await post(app, { 'x-forwarded-for': `104.22.160.${i + 1}, 198.51.100.20, 162.159.120.226, 10.25.77.91` }, '10.8.0.1');
        expect(res.statusCode).not.toBe(429);
      }
      const blocked = await post(app, { 'x-forwarded-for': '104.22.160.250, 198.51.100.20, 162.159.120.226, 10.25.77.91' }, '10.8.0.1');
      expect(blocked.statusCode).toBe(429);
    });
  });

  it('falls back to the socket address when the proxy header is absent', async () => {
    await withApp('1', async (app) => {
      for (let i = 0; i < 30; i++) {
        const res = await post(app, {}, '10.3.0.1');
        expect(res.statusCode).not.toBe(429);
      }
      const blocked = await post(app, {}, '10.3.0.1');
      expect(blocked.statusCode).toBe(429);
    });
  });

  it('enforces the limit for concurrent requests from one client', async () => {
    await withApp('1', async (app) => {
      const responses = await Promise.all(
        Array.from({ length: 40 }, (_, i) => post(app, { 'x-forwarded-for': `192.0.2.${i + 1}, 198.51.100.12` }, '10.4.0.1')),
      );
      expect(responses.filter((res) => res.statusCode === 429)).toHaveLength(10);
      expect(responses.filter((res) => res.statusCode !== 429)).toHaveLength(30);
    });
  });

  it('applies a global per-endpoint limit that is independent of client identity', async () => {
    await withApp('1', async (app) => {
      for (let i = 0; i < 300; i++) {
        const ip = `100.${Math.floor(i / 250) + 64}.${(i % 250) + 1}.7`;
        const res = await post(app, { 'x-forwarded-for': ip }, '10.5.0.1');
        expect(res.statusCode).not.toBe(429);
      }
      const blocked = await post(app, { 'x-forwarded-for': '100.65.250.7' }, '10.5.0.1');
      expect(blocked.statusCode).toBe(429);
      expect(blocked.headers['retry-after']).toBe('60');
      expect(blocked.json()).toMatchObject({ error: expect.stringContaining('global rate limit exceeded') });
    });
  });
});

describe('write limiter without TRUST_PROXY', () => {
  it('ignores forwarding headers and keys on the socket address', async () => {
    await withApp('0', async (app) => {
      for (let i = 0; i < 30; i++) {
        const res = await post(app, { 'x-forwarded-for': `203.0.113.${i + 1}` }, '10.6.0.1');
        expect(res.statusCode).not.toBe(429);
      }
      const blocked = await post(app, { 'x-forwarded-for': '203.0.113.250' }, '10.6.0.1');
      expect(blocked.statusCode).toBe(429);
    });
  });
});
