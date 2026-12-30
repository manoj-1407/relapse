import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Context } from '../src/context.js';
import { buildServer } from '../src/server.js';

/**
 * End-to-end incident lifecycle through the public HTTP API, from the point of
 * view of an external agent that knows nothing about the UI:
 *
 *   incident intake → reasoning → verified outcome → memory changes the next
 *   decision → guard allow/block/stale → contradiction surfaced → escalation →
 *   approval → single-use simulated execution → outcome verification.
 *
 * Offline mode gives deterministic decisions and zero API keys. The PostgreSQL
 * durability path is covered separately by the embedded PostgreSQL suite.
 */
describe('complete incident lifecycle over HTTP', () => {
  let app: Awaited<ReturnType<typeof buildServer>>;
  let baseUrl = '';
  let cookie = '';

  const call = async (method: 'GET' | 'POST', path: string, payload?: Record<string, unknown>) => {
    const res = await fetch(baseUrl + path, {
      method,
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    const raw = res.headers.getSetCookie?.() ?? [];
    if (raw.length) cookie = raw.map((entry) => entry.split(';')[0]).join('; ');
    const text = await res.text();
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      /* keep text */
    }
    return { status: res.status, body: body as Record<string, any> };
  };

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

  it('learns from a failed action and changes the next decision for the same incident', async () => {
    const spec = { serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v1' };
    const first = await call('POST', '/api/incident', spec);
    expect(first.status).toBe(200);
    expect(first.body.off.decision.action).toBe('restart_pods');
    expect(first.body.on.ok).toBe(false);
    expect(first.body.on.decision.action).toBe('restart_pods');

    const second = await call('POST', '/api/incident', spec);
    expect(second.status).toBe(200);
    // The failed action is now banned by verified memory, so the next decision changes.
    expect(second.body.on.decision.banned).toContain('restart_pods');
    expect(second.body.on.decision.action).not.toBe('restart_pods');
    expect(second.body.on.ok).toBe(true);
    expect(second.body.on.source).not.toBe('stateless');
    // The stateless baseline has no memory and reaches for the same naive action again.
    expect(second.body.off.decision.action).toBe('restart_pods');

    const session = await call('GET', '/api/session');
    expect(session.status).toBe(200);
    expect(session.body.metrics.incidents).toBe(2);
    expect(session.body.results).toHaveLength(2);
  });

  it('guards allow, block and stale correctly for an external caller, and surfaces contradictions', async () => {
    const subject = `lifecycle-contradiction-${Date.now()}`;
    const context = { version: 'v1', signature: 'db-pool-exhaustion', env: 'nonprod' as const };
    const action = 'add_lock_timeout'; // risk: low, so policy does not escalate in coding/nonprod

    const fresh = await call('POST', '/api/guard', { domain: 'coding', subject, context, proposedAction: action });
    expect(fresh.status).toBe(200);
    expect(fresh.body.verdict).toBe('allow');

    // Record a failure, then a success on the same version: the latest outcome decides.
    expect((await call('POST', '/api/outcome', { domain: 'coding', subject, context, action, outcome: 'failed' })).status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 15));
    expect((await call('POST', '/api/outcome', { domain: 'coding', subject, context, action, outcome: 'worked' })).status).toBe(200);

    const afterWorked = await call('POST', '/api/guard', { domain: 'coding', subject, context, proposedAction: action });
    expect(afterWorked.body.verdict).toBe('allow');
    expect(afterWorked.body.evidence.some((entry: { class: string }) => entry.class === 'verified')).toBe(true);

    const lifecycle = await call('GET', '/api/lifecycle');
    const contradiction = lifecycle.body.contradictions.find(
      (entry: { subject?: string; serviceId: string; action: string; version: string }) =>
        (entry.serviceId === subject || entry.subject === subject) && entry.action === action && entry.version === 'v1',
    );
    expect(contradiction).toBeTruthy();
    expect(contradiction.worked).toBeGreaterThanOrEqual(1);
    expect(contradiction.failed).toBeGreaterThanOrEqual(1);
    expect(contradiction.resolution).toMatch(/latest outcome/i);

    // A later failure becomes the latest outcome and the guard blocks the action.
    await new Promise((resolve) => setTimeout(resolve, 15));
    expect((await call('POST', '/api/outcome', { domain: 'coding', subject, context, action, outcome: 'failed' })).status).toBe(200);
    const afterFailed = await call('POST', '/api/guard', { domain: 'coding', subject, context, proposedAction: action });
    expect(afterFailed.body.verdict).toBe('block');
    expect(afterFailed.body.reason).toMatch(/verified to fail/i);

    // Stale evidence: a success on an older version is not proof for the new one.
    const staleSubject = `lifecycle-stale-${Date.now()}`;
    await call('POST', '/api/outcome', {
      domain: 'coding',
      subject: staleSubject,
      context: { version: 'v1', signature: 'db-pool-exhaustion', env: 'nonprod' },
      action,
      outcome: 'worked',
    });
    const stale = await call('POST', '/api/guard', {
      domain: 'coding',
      subject: staleSubject,
      context: { version: 'v2', signature: 'db-pool-exhaustion', env: 'nonprod' },
      proposedAction: action,
    });
    expect(stale.body.verdict).toBe('stale');
  });

  it('requires approval in production, executes once (simulated), and records the verified outcome', async () => {
    const subject = `lifecycle-approval-${Date.now()}`;
    const action = 'add_lock_timeout';
    const context = { version: 'v2', signature: 'db-pool-exhaustion', env: 'prod' as const };

    const escalated = await call('POST', '/api/guard', { domain: 'sre', subject, context, proposedAction: action });
    expect(escalated.status).toBe(200);
    expect(escalated.body.verdict).toBe('escalate');
    expect(escalated.body.policy?.requiresApproval).toBe(true);

    const queue = await call('GET', '/api/approvals');
    expect(queue.status).toBe(200);
    const pending = (queue.body.pending as Array<Record<string, any>>).find((entry) => entry.subject === subject);
    expect(pending).toBeTruthy();
    expect(pending?.expiresAt).toBeTruthy();

    // Not approved yet: execution is refused.
    const early = await call('POST', '/api/execute', { approvalId: pending?.id, subject, version: 'v2', signature: 'db-pool-exhaustion', action });
    expect(early.status).toBe(409);

    const decided = await call('POST', '/api/approvals/decide', { id: pending?.id, decision: 'approve', approver: 'test-operator', reason: 'window approved for test' });
    expect(decided.status).toBe(200);

    // Wrong action is refused and does not consume the approval.
    const mismatch = await call('POST', '/api/execute', { approvalId: pending?.id, subject, version: 'v2', signature: 'db-pool-exhaustion', action: 'restart_pods' });
    expect(mismatch.status).toBe(409);

    const [first, second] = await Promise.all([
      call('POST', '/api/execute', { approvalId: pending?.id, subject, version: 'v2', signature: 'db-pool-exhaustion', action }),
      call('POST', '/api/execute', { approvalId: pending?.id, subject, version: 'v2', signature: 'db-pool-exhaustion', action }),
    ]);
    expect([first.status, second.status].sort()).toEqual([200, 409]);
    const ok = first.status === 200 ? first : second;
    expect(ok.body.simulated).toBe(true);
    expect(ok.body.plan.simulated).toBe(true);
    expect(ok.body.approval.consumedAt).toBeTruthy();

    // Outcome verification: record what actually happened, then guard again.
    const recorded = await call('POST', '/api/outcome', { domain: 'sre', subject, context: { version: 'v2', signature: 'db-pool-exhaustion', env: 'nonprod' }, action, outcome: 'worked' });
    expect(recorded.status).toBe(200);
    const after = await call('POST', '/api/guard', {
      domain: 'sre',
      subject,
      context: { version: 'v2', signature: 'db-pool-exhaustion', env: 'nonprod' },
      proposedAction: action,
    });
    expect(after.body.verdict).toBe('allow');
    expect(after.body.evidence.some((entry: { class: string }) => entry.class === 'verified')).toBe(true);
  });
});
