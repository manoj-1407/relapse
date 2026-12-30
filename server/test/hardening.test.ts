import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Context } from '../src/context.js';
import { buildServer } from '../src/server.js';

/**
 * Cross-cutting HTTP hardening: correlation ids, security headers, cache
 * policy, a uniform error envelope for malformed JSON, and unknown API routes
 * returning JSON rather than the SPA shell.
 */
describe('HTTP hardening', () => {
  let app: Awaited<ReturnType<typeof buildServer>>;

  beforeAll(async () => {
    app = await buildServer(new Context(), { publicDemo: true });
  });
  afterAll(async () => {
    await app.close();
  });

  it('adds a request id, cache and security headers to API responses', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(String(res.headers['content-security-policy'])).toContain("default-src 'self'");
  });

  it('returns a JSON error envelope with the request id for malformed JSON', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/incident',
      headers: { 'content-type': 'application/json' },
      payload: '{"serviceId":',
    });
    expect(res.statusCode).toBe(400);
    const body = res.json() as { error?: unknown; requestId?: unknown };
    expect(typeof body.error).toBe('string');
    expect(body.requestId).toBe(res.headers['x-request-id']);
  });

  it('returns JSON 404 for unknown API routes', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/no-such-route' });
    expect(res.statusCode).toBe(404);
    expect(String(res.headers['content-type'])).toContain('application/json');
    expect(res.json()).toMatchObject({ error: 'not found' });
  });

  it('rejects cross-origin writes before they reach a handler', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/incident',
      headers: { origin: 'https://evil.example', host: 'localhost:8787' },
      payload: { serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v1' },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: 'cross-origin request denied' });
  });
});
