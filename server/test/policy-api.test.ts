import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Context } from '../src/context.js';
import { buildServer } from '../src/server.js';
import type { ApprovalEntry } from '../src/approvals.js';
import type { Policy } from '../src/policy.js';
import type { GuardResult } from '../src/types.js';

/**
 * The policy-as-code and approval-queue API surface. Runs against the real
 * shipped `relapse.policy.yaml` (offline, deterministic): a production action
 * that memory would clear is escalated by policy, lands in the queue, and an
 * operator's decision is recorded as a human attestation.
 */
describe('policy and approvals API', () => {
  let app: Awaited<ReturnType<typeof buildServer>>;
  let authCookie = '';
  const request = (options: { method: 'GET' | 'POST'; url: string; payload?: Record<string, unknown> }) =>
    app.inject({ ...options, headers: { cookie: authCookie } });

  beforeAll(async () => {
    app = await buildServer(new Context());
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'operator@example.test', password: 'test-operator-password' } });
    expect(login.statusCode).toBe(200);
    const cookie = login.headers['set-cookie'];
    authCookie = (Array.isArray(cookie) ? cookie[0] : cookie)?.split(';')[0] ?? '';
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/policy serves the active policy and its source', async () => {
    const res = await request({ method: 'GET', url: '/api/policy' });
    expect(res.statusCode).toBe(200);
    const policy = res.json() as Policy;
    expect(policy.source).toBe('file');
    expect(policy.version).toBe(1);
    expect(policy.domains.sre.neverAutoRunInProd).toBe(true);
    expect(policy.domains.coding.neverAutoRunInProd).toBe(false);
    expect(policy.domains.ci.ttlDays).toBe(14);
  });

  it('escalates a production action by policy, then records a human decision', async () => {
    // Memory has never seen this subject, so memory would allow the action. The
    // policy rule "never auto-run in production" is what escalates it.
    const guard = await request({
      method: 'POST',
      url: '/api/guard',
      payload: { domain: 'sre', subject: 'policy-demo-api', context: { version: 'v9', signature: 'db-pool-exhaustion', env: 'prod' }, proposedAction: 'raise_pool_size' },
    });
    expect(guard.statusCode).toBe(200);
    const result = guard.json() as GuardResult;
    expect(result.verdict).toBe('escalate');
    expect(result.policy).toMatchObject({ rule: 'neverAutoRunInProd', requiresApproval: true });

    const queue = await request({ method: 'GET', url: '/api/approvals' });
    expect(queue.statusCode).toBe(200);
    const body = queue.json() as { pending: ApprovalEntry[]; entries: ApprovalEntry[] };
    const pending = body.pending.find((entry) => entry.subject === 'policy-demo-api');
    expect(pending).toBeTruthy();
    expect(pending?.status).toBe('pending');
    expect(pending?.env).toBe('prod');
    expect(pending?.rule).toBe('neverAutoRunInProd');

    const decide = await request({
      method: 'POST',
      url: '/api/approvals/decide',
      payload: { id: pending?.id, decision: 'approve', approver: 'ada@example.test', reason: 'low-traffic window' },
    });
    expect(decide.statusCode).toBe(200);
    const decided = (decide.json() as { ok: boolean; entry: ApprovalEntry }).entry;
    expect(decided.status).toBe('approved');
    expect(decided.decidedBy).toBe('ada@example.test');
    expect(decided.decisionReason).toBe('low-traffic window');

    const after = (await request({ method: 'GET', url: '/api/approvals' })).json() as { pending: ApprovalEntry[] };
    expect(after.pending.find((entry) => entry.id === pending?.id)).toBeFalsy();
  });

  it('rejects a malformed decision, an unknown id, and a repeated decision', async () => {
    const missingReason = await request({ method: 'POST', url: '/api/approvals/decide', payload: { id: 'apr_00001', decision: 'approve', approver: 'ada' } });
    expect(missingReason.statusCode).toBe(422);

    const badDecision = await request({ method: 'POST', url: '/api/approvals/decide', payload: { id: 'apr_00001', decision: 'maybe', approver: 'ada', reason: 'x' } });
    expect(badDecision.statusCode).toBe(422);

    const unknown = await request({ method: 'POST', url: '/api/approvals/decide', payload: { id: 'apr_99999', decision: 'deny', approver: 'ada', reason: 'x' } });
    expect(unknown.statusCode).toBe(404);

    const first = (await request({ method: 'GET', url: '/api/approvals' })).json() as { entries: ApprovalEntry[] };
    const decided = first.entries.find((entry) => entry.status !== 'pending');
    const repeat = await request({ method: 'POST', url: '/api/approvals/decide', payload: { id: decided?.id, decision: 'deny', approver: 'ada', reason: 'changed my mind' } });
    expect(repeat.statusCode).toBe(409);
  });
});
