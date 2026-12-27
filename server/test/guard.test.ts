import { describe, expect, it } from 'vitest';
import { Relapse } from '../src/agent.js';
import { MAX_STRIKES } from '../src/catalog.js';
import { Ledger } from '../src/ledger.js';
import { OfflineMemory } from '../src/memory.js';
import type { GuardRequest, Outcome, RecalledMemory } from '../src/types.js';

const REQ: GuardRequest = {
  domain: 'sre',
  subject: 'checkout-api',
  context: { version: 'v2', signature: 'db-pool-exhaustion' },
  proposedAction: 'raise_pool_size',
};

function fresh() {
  const memory = new OfflineMemory();
  const ledger = new Ledger();
  const agent = new Relapse({ bank: 'guard-bank', memory, ledger });
  return { memory, ledger, agent };
}

/** A memory backend that fails every recall, to exercise the memory-down guard. */
class DownMemory extends OfflineMemory {
  override async recall(): Promise<never> {
    throw new Error('simulated memory outage');
  }
}

describe('Relapse.guard (verdicts)', () => {
  it('allows an action with no verified failure on this version', async () => {
    const { agent } = fresh();
    const res = await agent.guard(REQ);
    expect(res.verdict).toBe('allow');
    expect(res.action).toBe('raise_pool_size');
    expect(res.subject).toBe('checkout-api');
    expect(res.version).toBe('v2');
    expect(res.alternatives).toEqual([]);
    expect(res.evidence).toEqual([]);
    expect(res.requestId).toMatch(/^grd_/);
  });

  it('blocks an action verified to fail on this exact version', async () => {
    const { agent, ledger } = fresh();
    ledger.add({ serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v2', action: 'raise_pool_size', outcome: 'failed', at: 't1' });
    ledger.add({ serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v2', action: 'kill_long_transactions', outcome: 'worked', at: 't2' });

    const res = await agent.guard(REQ);
    expect(res.verdict).toBe('block');
    expect(res.reason).toMatch(/verified to fail/);
    expect(res.alternatives).toContain('kill_long_transactions');
    expect(res.alternatives).not.toContain('raise_pool_size');
    expect(res.evidence[0]?.class).toBe('verified');
  });

  it('marks an action that only worked on an older version as stale', async () => {
    const { agent, ledger } = fresh();
    ledger.add({ serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v1', action: 'raise_pool_size', outcome: 'worked', at: 't1' });

    const res = await agent.guard(REQ);
    expect(res.verdict).toBe('stale');
    expect(res.reason).toMatch(/older version/);
  });

  it('allows an action verified to work on this version', async () => {
    const { agent, ledger } = fresh();
    ledger.add({ serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v2', action: 'raise_pool_size', outcome: 'worked', at: 't1' });

    const res = await agent.guard(REQ);
    expect(res.verdict).toBe('allow');
    expect(res.reason).toMatch(/verified to work/);
  });

  it('escalates once the version has hit the strike limit', async () => {
    const { agent, ledger } = fresh();
    for (const action of ['raise_pool_size', 'kill_long_transactions', 'add_pgbouncer']) {
      ledger.add({ serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v2', action, outcome: 'failed', at: `t-${action}` });
    }
    const res = await agent.guard({ ...REQ, proposedAction: 'restart_pods' });
    expect(res.verdict).toBe('escalate');
    expect(res.reason).toContain(String(MAX_STRIKES));
  });

  it('escalates rather than clearing an action when memory is down', async () => {
    const agent = new Relapse({ bank: 'guard-bank', memory: new DownMemory(), ledger: new Ledger() });
    const res = await agent.guard(REQ);
    expect(res.verdict).toBe('escalate');
    expect(res.reason).toMatch(/unavailable/i);
    expect(res.evidence).toEqual([]);
  });
});

describe('Relapse.guard (trust order)', () => {
  it('never lets a postmortem note block an action on its own', async () => {
    const { agent } = fresh();
    await agent.teach('checkout-api', 'Never run raise_pool_size again, it broke the database.');
    const res = await agent.guard(REQ);
    expect(res.verdict).toBe('allow');
    expect(res.evidence.some((e) => e.class === 'assertion')).toBe(true);
  });

  it('blocks from a recorded outcome via the guard loop', async () => {
    const { agent } = fresh();
    await agent.recordAction({
      domain: 'sre',
      subject: 'checkout-api',
      context: { version: 'v2', signature: 'db-pool-exhaustion' },
      action: 'raise_pool_size',
      outcome: 'failed',
    });
    const res = await agent.guard(REQ);
    expect(res.verdict).toBe('block');
    expect(res.memoryMode).toBe('offline');
  });

  it('blocks a verified failure even when the action is outside the catalog playbook', async () => {
    // 'connection-leak' lists restart_pods/raise_fd_limit/scale_replicas as its
    // remedies. A failure of anything else on this version must still block, and
    // the evidence must never disagree with the verdict.
    const { agent } = fresh();
    const request: GuardRequest = {
      domain: 'sre',
      subject: 'auth-service',
      context: { version: 'v7', signature: 'connection-leak' },
      proposedAction: 'bump-max-connections',
    };
    await agent.recordAction({
      domain: 'sre',
      subject: 'auth-service',
      context: { version: 'v7', signature: 'connection-leak' },
      action: 'bump-max-connections',
      outcome: 'failed',
    });
    const res = await agent.guard(request);
    expect(res.verdict).toBe('block');
    expect(res.evidence.some((entry) => entry.class === 'verified')).toBe(true);
  });

  it('redacts secrets in an outcome note before retaining it', async () => {
    const { agent, memory } = fresh();
    const secret = ['AKIA', 'IOSFODNN7EXAMPLE'].join('');
    const { redacted } = await agent.recordAction({
      domain: 'sre',
      subject: 'checkout-api',
      context: { version: 'v2', signature: 'db-pool-exhaustion' },
      action: 'kill_long_transactions',
      outcome: 'worked',
      note: `Rotated the key ${secret} and it recovered.`,
    });
    expect(redacted).toBeGreaterThan(0);
    const stored: RecalledMemory[] = await memory.list('guard-bank', 50);
    expect(stored.some((row) => row.text.includes(secret))).toBe(false);
  });
});

describe('Relapse.recordAction', () => {
  it('records an outcome that a later guard call can act on', async () => {
    const { agent, ledger } = fresh();
    const outcome: Outcome = 'worked';
    await agent.recordAction({
      domain: 'coding',
      subject: 'repo-checkout',
      context: { version: 'sha-abc123', signature: 'flaky-test-lock' },
      action: 'retry-with-lock',
      outcome,
    });
    expect(ledger.size).toBe(1);
    const res = await agent.guard({
      domain: 'coding',
      subject: 'repo-checkout',
      context: { version: 'sha-abc123', signature: 'flaky-test-lock' },
      proposedAction: 'retry-with-lock',
    });
    expect(res.verdict).toBe('allow');
    expect(res.reason).toMatch(/verified to work/);
  });
});
