import { describe, expect, it } from 'vitest';
import { ApprovalQueue } from '../src/approvals.js';

/**
 * The human approval queue: escalations wait for a person, identical ones are
 * de-duplicated, and a decision records who decided and why. The queue itself
 * never touches memory — the caller retains the attestation — so these tests
 * stay about the queue's own state machine.
 */

const escalation = {
  requestId: 'grd_1',
  domain: 'sre' as const,
  subject: 'checkout-api',
  version: 'v2',
  signature: 'db-pool-exhaustion',
  action: 'raise_pool_size',
  env: 'prod' as const,
  rule: 'neverAutoRunInProd' as const,
  reason: 'needs a human',
};

describe('approval queue', () => {
  it('enqueues a pending escalation with a stable id', () => {
    const queue = new ApprovalQueue();
    const entry = queue.enqueue(escalation);
    expect(entry.id).toBe('apr_00001');
    expect(entry.status).toBe('pending');
    expect(entry.at).toBeTruthy();
    expect(queue.size).toBe(1);
    expect(queue.pending()).toHaveLength(1);
  });

  it('de-duplicates identical pending escalations', () => {
    const queue = new ApprovalQueue();
    const first = queue.enqueue(escalation);
    const second = queue.enqueue(escalation);
    expect(second.id).toBe(first.id);
    expect(queue.size).toBe(1);
  });

  it('keeps escalations that differ by action or rule', () => {
    const queue = new ApprovalQueue();
    queue.enqueue(escalation);
    queue.enqueue({ ...escalation, action: 'restart_pods' });
    queue.enqueue({ ...escalation, rule: 'maxStrikes' });
    expect(queue.size).toBe(3);
  });

  it('approves an escalation and records the operator and reason', () => {
    const queue = new ApprovalQueue();
    const entry = queue.enqueue(escalation);
    const result = queue.decide(entry.id, { decision: 'approve', approver: 'ada@example.test', reason: 'low traffic window' });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('expected ok');
    expect(result.entry.status).toBe('approved');
    expect(result.entry.decidedBy).toBe('ada@example.test');
    expect(result.entry.decisionReason).toBe('low traffic window');
    expect(result.entry.decidedAt).toBeTruthy();
    expect(queue.pending()).toHaveLength(0);
    expect(queue.list()).toHaveLength(1);
  });

  it('denies an escalation', () => {
    const queue = new ApprovalQueue();
    const entry = queue.enqueue(escalation);
    const result = queue.decide(entry.id, { decision: 'deny', approver: 'ada@example.test', reason: 'too risky' });
    expect(result.ok && result.entry.status).toBe('denied');
  });

  it('reports a missing entry and refuses to decide twice', () => {
    const queue = new ApprovalQueue();
    expect(queue.decide('apr_99999', { decision: 'approve', approver: 'a', reason: 'r' })).toEqual({ ok: false, error: 'not-found' });
    const entry = queue.enqueue(escalation);
    queue.decide(entry.id, { decision: 'approve', approver: 'a', reason: 'r' });
    expect(queue.decide(entry.id, { decision: 'deny', approver: 'b', reason: 'r' })).toEqual({ ok: false, error: 'already-decided' });
  });

  it('lets an identical escalation be re-queued after a decision', () => {
    const queue = new ApprovalQueue();
    const first = queue.enqueue(escalation);
    queue.decide(first.id, { decision: 'deny', approver: 'a', reason: 'no' });
    const second = queue.enqueue(escalation);
    expect(second.id).not.toBe(first.id);
    expect(queue.size).toBe(2);
    expect(queue.pending()).toHaveLength(1);
  });

  it('clears back to empty', () => {
    const queue = new ApprovalQueue();
    queue.enqueue(escalation);
    queue.clear();
    expect(queue.size).toBe(0);
    expect(queue.list()).toEqual([]);
  });

  it('expires pending entries older than APPROVAL_TTL_MS and allows re-queuing', () => {
    const queue = new ApprovalQueue();
    // Enqueue an escalation with an at timestamp far in the past
    const past = new Date(Date.now() - 25 * 60 * 60_000).toISOString(); // 25 hours ago
    const old = queue.enqueue({ ...escalation, at: past });
    expect(old.status).toBe('pending');

    // Calling list() or pending() triggers expiration
    const now = Date.now();
    expect(queue.pending(now)).toHaveLength(0);
    expect(queue.list(now).find((e) => e.id === old.id)?.status).toBe('expired');

    // A new identical escalation can now be enqueued (the old one is expired)
    const fresh = queue.enqueue(escalation);
    expect(fresh.id).not.toBe(old.id);
    expect(fresh.status).toBe('pending');
    expect(queue.pending()).toHaveLength(1);
  });

  it('does not expire entries decided within the TTL window', () => {
    const queue = new ApprovalQueue();
    const entry = queue.enqueue(escalation);
    queue.decide(entry.id, { decision: 'approve', approver: 'a', reason: 'ok' });
    // Decided entries should not be re-marked as expired
    const future = Date.now() + 48 * 60 * 60_000;
    const listed = queue.list(future).find((e) => e.id === entry.id);
    expect(listed?.status).toBe('approved');
  });

  it('cannot approve an already-expired entry', () => {
    const queue = new ApprovalQueue();
    const past = new Date(Date.now() - 25 * 60 * 60_000).toISOString();
    const old = queue.enqueue({ ...escalation, at: past });
    // Force expiration by calling pending()
    expect(queue.pending()).toHaveLength(0);
    expect(old.status).toBe('expired');
    // Trying to approve it now should return already-decided (expired counts as decided)
    const result = queue.decide(old.id, { decision: 'approve', approver: 'a', reason: 'late' });
    expect(result).toEqual({ ok: false, error: 'already-decided' });
  });
});
