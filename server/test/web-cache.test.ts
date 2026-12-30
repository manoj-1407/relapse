import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Regression test for the web client's short-TTL GET cache. It runs in Node
 * with a mocked fetch: no browser is needed to check the cache rules.
 */
const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe('web API GET cache', () => {
  it('does not let a GET that started before clearApiCache write its late response into the cache', async () => {
    const { api, clearApiCache } = await import('../../web/src/lib/api.js');
    let resolveFirst: ((res: Response) => void) | undefined;
    let calls = 0;
    globalThis.fetch = vi.fn(() => {
      calls += 1;
      if (calls === 1) {
        return new Promise<Response>((resolve) => { resolveFirst = resolve; });
      }
      return Promise.resolve(new Response(JSON.stringify({ marker: 'fresh' }), { status: 200, headers: { 'content-type': 'application/json' } }));
    }) as unknown as typeof fetch;

    const slow = api.config(); // in flight, carries the old identity's response
    clearApiCache(); // sign-out / sign-in / session expiry
    resolveFirst?.(new Response(JSON.stringify({ marker: 'stale' }), { status: 200, headers: { 'content-type': 'application/json' } }));
    await slow;

    const next = await api.config();
    expect(calls).toBe(2);
    expect(next).toMatchObject({ marker: 'fresh' });
  });

  it('still deduplicates identical GETs while the cache is not cleared', async () => {
    const { api, clearApiCache } = await import('../../web/src/lib/api.js');
    clearApiCache();
    let calls = 0;
    let resolveFetch: ((res: Response) => void) | undefined;
    globalThis.fetch = vi.fn(() => {
      calls += 1;
      return new Promise<Response>((resolve) => { resolveFetch = resolve; });
    }) as unknown as typeof fetch;

    const a = api.config();
    const b = api.config();
    expect(calls).toBe(1);
    resolveFetch?.(new Response(JSON.stringify({ marker: 'shared' }), { status: 200, headers: { 'content-type': 'application/json' } }));
    expect(await a).toEqual(await b);
    // A third call inside the TTL is served from the cache with no request.
    expect(await api.config()).toMatchObject({ marker: 'shared' });
    expect(calls).toBe(1);
  });
});
