import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GuardBlockedError, RelapseClient, RelapseError } from '../../packages/sdk/src/index.js';
import { Context } from '../src/context.js';
import { buildServer } from '../src/server.js';

/**
 * The integration story: an external client that knows nothing about Relapse's
 * UI can guard an action and record an outcome over plain HTTP, and the guard
 * then blocks the action it has learned to fail. Runs against a real listening
 * server via the shipped SDK (which carries the public-demo visitor cookie).
 */
describe('Agent Guard over HTTP (via the SDK)', () => {
  let app: Awaited<ReturnType<typeof buildServer>>;
  let baseUrl = '';

  beforeAll(async () => {
    app = await buildServer(new Context(), { publicDemo: true });
    await app.listen({ port: 0, host: '127.0.0.1' });
    const address = app.server.address();
    const port = address && typeof address === 'object' ? address.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await app.close();
  });

  it('allows a fresh action, then blocks it after a recorded failure', async () => {
    const client = new RelapseClient({ baseUrl });
    const request = {
      domain: 'sre' as const,
      subject: 'checkout-api',
      context: { version: 'v3', signature: 'db-pool-exhaustion' },
      proposedAction: 'raise_pool_size',
    };

    const first = await client.guard(request);
    expect(first.verdict).toBe('allow');
    expect(first.memoryMode).toBe('offline');

    const recorded = await client.record({
      domain: 'sre',
      subject: 'checkout-api',
      context: { version: 'v3', signature: 'db-pool-exhaustion' },
      action: 'raise_pool_size',
      outcome: 'failed',
    });
    expect(recorded.ok).toBe(true);

    const second = await client.guard(request);
    expect(second.verdict).toBe('block');
    expect(second.evidence.some((entry) => entry.class === 'verified')).toBe(true);
  });

  it('guardOrThrow raises GuardBlockedError once the action is known-bad', async () => {
    const client = new RelapseClient({ baseUrl });
    const request = {
      domain: 'ci' as const,
      subject: 'pipeline-main',
      context: { version: 'build-42', signature: 'flaky-integration' },
      proposedAction: 'retry-twice',
    };
    await client.guardOrThrow(request);
    await client.record({ domain: 'ci', subject: 'pipeline-main', context: { version: 'build-42', signature: 'flaky-integration' }, action: 'retry-twice', outcome: 'failed' });
    await expect(client.guardOrThrow(request)).rejects.toBeInstanceOf(GuardBlockedError);
  });

  it('rejects an invalid domain with a 422', async () => {
    const client = new RelapseClient({ baseUrl });
    const invalid = { domain: 'nope' as never, subject: 'x', context: { version: 'v1', signature: 's' }, proposedAction: 'a' };
    await expect(client.guard(invalid)).rejects.toBeInstanceOf(RelapseError);
    await expect(client.guard(invalid)).rejects.toMatchObject({ status: 422 });
  });

  it('is gated when public demo mode is off', async () => {
    const gated = await buildServer(new Context(), { publicDemo: false });
    try {
      const res = await gated.inject({
        method: 'POST',
        url: '/api/guard',
        payload: { domain: 'sre', subject: 'checkout-api', context: { version: 'v1', signature: 'db-pool-exhaustion' }, proposedAction: 'raise_pool_size' },
      });
      expect([401, 503]).toContain(res.statusCode);
    } finally {
      await gated.close();
    }
  });
});
