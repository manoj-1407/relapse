import { describe, expect, it } from 'vitest';
import { Relapse, judge } from '../src/agent.js';
import { MAX_STRIKES } from '../src/catalog.js';
import { Ledger } from '../src/ledger.js';
import { OfflineMemory } from '../src/memory.js';
import type { Incident } from '../src/types.js';

const INC: Incident = { serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v2', symptom: 'pool errors' };

function fresh() {
  const memory = new OfflineMemory();
  const ledger = new Ledger();
  const agent = new Relapse({ bank: 'test-bank', memory, ledger });
  return { memory, ledger, agent };
}

describe('judge', () => {
  it('scopes banned/proven to the target version and marks older wins stale', () => {
    const { banned, proven, stale } = judge(
      [
        { action: 'a', version: 'v1', outcome: 'failed', at: '2024-01-01T00:00:00Z' },
        { action: 'b', version: 'v1', outcome: 'worked', at: '2024-01-01T00:00:01Z' },
        { action: 'c', version: 'v2', outcome: 'worked', at: '2024-01-01T00:00:02Z' },
      ],
      'v1',
    );
    expect([...banned]).toEqual(['a']);
    expect([...proven]).toEqual(['b']);
    expect([...stale]).toEqual(['c']);
  });

  it('lets the latest outcome on a version win', () => {
    const { banned, proven } = judge(
      [
        { action: 'a', version: 'v1', outcome: 'worked', at: '2024-01-01T00:00:00Z' },
        { action: 'a', version: 'v1', outcome: 'failed', at: '2024-01-02T00:00:00Z' },
      ],
      'v1',
    );
    expect(banned.has('a')).toBe(true);
    expect(proven.has('a')).toBe(false);
  });

  it('removes an action from stale once it is proven or banned on the version', () => {
    const { stale } = judge(
      [
        { action: 'a', version: 'v1', outcome: 'worked', at: '2024-01-01T00:00:00Z' },
        { action: 'a', version: 'v2', outcome: 'worked', at: '2024-01-02T00:00:00Z' },
      ],
      'v2',
    );
    expect(stale.has('a')).toBe(false);
  });
});

describe('Relapse.decide (stateless)', () => {
  it('never consults memory and cannot learn', async () => {
    const { agent, ledger } = fresh();
    const d = await agent.decide(INC, { useMemory: false });
    expect(d.memoryUsed).toBe(false);
    expect(d.banned).toEqual([]);
    expect(d.proven).toEqual([]);
    expect(['model', 'offline']).toContain(d.source);
    expect(ledger.size).toBe(0);
    expect(d.action.length).toBeGreaterThan(0);
  });
});

describe('Relapse.decide (memory agent)', () => {
  it('bans a fix that failed on the exact version', async () => {
    const { agent, ledger } = fresh();
    ledger.add({ serviceId: INC.serviceId, signatureId: INC.signatureId, version: 'v2', action: 'raise_pool_size', outcome: 'failed', at: 't1' });

    const d = await agent.decide(INC, { useMemory: true });
    expect(d.memoryUsed).toBe(true);
    expect(d.banned).toContain('raise_pool_size');
    expect(d.action).not.toBe('raise_pool_size');
  });

  it('uses original timestamps when semantic recall returns outcomes out of order', async () => {
    const { agent, memory } = fresh();
    await memory.retain('test-bank', "On checkout-api v2, for 'db-pool-exhaustion', the action raise_pool_size worked.", {
      tags: ['service:checkout-api', 'sig:db-pool-exhaustion', 'kind:outcome'],
      metadata: { kind: 'outcome', service: 'checkout-api', version: 'v2', action: 'raise_pool_size', outcome: 'worked', at: '2026-01-01T00:00:00.000Z' },
      timestamp: new Date('2026-01-01T00:00:00.000Z'),
    });
    await memory.retain('test-bank', "On checkout-api v2, for 'db-pool-exhaustion', the action raise_pool_size failed.", {
      tags: ['service:checkout-api', 'sig:db-pool-exhaustion', 'kind:outcome'],
      metadata: { kind: 'outcome', service: 'checkout-api', version: 'v2', action: 'raise_pool_size', outcome: 'failed', at: '2026-01-02T00:00:00.000Z' },
      timestamp: new Date('2026-01-02T00:00:00.000Z'),
    });
    const decision = await agent.decide(INC, { useMemory: true });
    expect(decision.banned).toContain('raise_pool_size');
    expect(decision.proven).not.toContain('raise_pool_size');
  });

  it('ignores remembered actions outside the signature allowlist', async () => {
    const { agent, ledger } = fresh();
    ledger.add({ serviceId: INC.serviceId, signatureId: INC.signatureId, version: INC.version, action: 'delete_database', outcome: 'worked', at: 't1' });
    const decision = await agent.decide(INC, { useMemory: true });
    expect(decision.action).not.toBe('delete_database');
    expect(decision.proven).not.toContain('delete_database');
  });

  it('reconstructs exact policy from persistent memory after a process restart', async () => {
    const memory = new OfflineMemory();
    const first = new Relapse({ bank: 'test-bank', memory, ledger: new Ledger() });
    await first.record(INC, { incident: INC, action: 'kill_long_transactions', reason: 'verified', source: 'policy', confidence: 0.9, banned: [], proven: [], stale: [], transfer: [], recalled: [], notes: [], tokens: 0, latencyMs: 1, memoryUsed: true, trace: [] }, 'worked');

    const restarted = new Relapse({ bank: 'test-bank', memory, ledger: new Ledger() });
    const decision = await restarted.decide(INC, { useMemory: true });

    expect(decision.source).toBe('memory');
    expect(decision.action).toBe('kill_long_transactions');
    expect(decision.proven).toContain('kill_long_transactions');
    expect(decision.tokens).toBe(0);
  });

  it('fails closed when durable outcome listing is unavailable', async () => {
    const memory = new OfflineMemory();
    memory.list = async () => {
      throw new Error('durable store unavailable');
    };
    const agent = new Relapse({ bank: 'test-bank', memory, ledger: new Ledger() });

    const decision = await agent.decide(INC, { useMemory: true });

    expect(decision.action).toBe('escalate');
    expect(decision.source).toBe('policy');
    expect(decision.trace.some((step) => step.kind === 'guard')).toBe(true);
  });

  it('reuses a proven fix with zero model tokens', async () => {
    const { agent } = fresh();
    await agent.record(INC, { incident: INC, action: 'kill_long_transactions', reason: 'verified', source: 'policy', confidence: 0.9, banned: [], proven: [], stale: [], transfer: [], recalled: [], notes: [], tokens: 0, latencyMs: 1, memoryUsed: true, trace: [] }, 'worked');

    const d = await agent.decide(INC, { useMemory: true });
    expect(d.source).toBe('memory');
    expect(d.action).toBe('kill_long_transactions');
    expect(d.proven).toContain('kill_long_transactions');
    expect(d.tokens).toBe(0);
    expect(d.confidence).toBeGreaterThan(0.9);
  });

  it('transfers a fix recalled from Hindsight for another service', async () => {
    const { agent, memory } = fresh();
    await memory.retain('test-bank', "On payments-gateway v2, for 'db-pool-exhaustion', the action kill_long_transactions worked.", {
      tags: ['service:payments-gateway', 'sig:db-pool-exhaustion', 'kind:outcome'],
      metadata: { kind: 'outcome', service: 'payments-gateway', signature: 'db-pool-exhaustion', version: 'v2', action: 'kill_long_transactions', outcome: 'worked' },
    });
    const decision = await agent.decide(INC, { useMemory: true });
    expect(decision.source).toBe('transfer');
    expect(decision.action).toBe('kill_long_transactions');
  });

  it('transfers a fix another service proved on the same signature+version', async () => {
    const { agent, ledger } = fresh();
    ledger.add({ serviceId: 'payments-gateway', signatureId: INC.signatureId, version: 'v2', action: 'kill_long_transactions', outcome: 'worked', at: 't1' });

    const d = await agent.decide(INC, { useMemory: true });
    expect(d.source).toBe('transfer');
    expect(d.action).toBe('kill_long_transactions');
    expect(d.transfer).toContain('kill_long_transactions');
  });

  it('escalates when every permitted action has failed on the current version', async () => {
    const { agent, ledger } = fresh();
    const actions = ['raise_pool_size', 'kill_long_transactions', 'add_pgbouncer', 'rollback_deploy', 'scale_replicas', 'restart_pods'];
    actions.forEach((action, index) => ledger.add({ serviceId: INC.serviceId, signatureId: INC.signatureId, version: INC.version, action, outcome: 'failed', at: `t${index}` }));
    const decision = await agent.decide(INC, { useMemory: true });
    expect(decision.action).toBe('escalate');
    expect(decision.banned).toHaveLength(actions.length);
  });

  it('escalates to a human after MAX_STRIKES failed fixes', async () => {
    const { agent, ledger } = fresh();
    const failed = ['raise_pool_size', 'kill_long_transactions', 'add_pgbouncer'];
    failed.slice(0, MAX_STRIKES).forEach((action, i) => {
      ledger.add({ serviceId: INC.serviceId, signatureId: INC.signatureId, version: 'v2', action, outcome: 'failed', at: `t${i}` });
    });

    const d = await agent.decide(INC, { useMemory: true });
    expect(d.source).toBe('policy');
    expect(d.action).toBe('escalate');
    expect(d.banned.length).toBeGreaterThanOrEqual(MAX_STRIKES);
  });
});

describe('Relapse.record / teach', () => {
  it('records an outcome to both the ledger and memory', async () => {
    const { agent, ledger, memory } = fresh();
    await agent.record(INC, { incident: INC, action: 'raise_pool_size', reason: 'verified', source: 'policy', confidence: 0.9, banned: [], proven: [], stale: [], transfer: [], recalled: [], notes: [], tokens: 0, latencyMs: 1, memoryUsed: true, trace: [] }, 'failed');

    expect(ledger.size).toBe(1);
    expect(ledger.history(INC.serviceId, INC.signatureId)).toHaveLength(1);
    const listed = await memory.list('test-bank');
    expect(listed).toHaveLength(1);
    expect(listed[0]!.text).toContain('raise_pool_size failed');
  });

  it('teaches a postmortem note that the agent can recall', async () => {
    const { agent, memory } = fresh();
    await agent.teach('checkout-api', 'Pool size must scale with replicas after v2.');
    const notes = await memory.recall('test-bank', 'pool', { tags: ['service:checkout-api', 'kind:note'] });
    expect(notes).toHaveLength(1);
    expect(notes[0]!.kind).toBe('note');
  });

  it('summarises lessons via reflect', async () => {
    const { agent } = fresh();
    await agent.record(INC, { incident: INC, action: 'raise_pool_size', reason: 'verified', source: 'policy', confidence: 0.9, banned: [], proven: [], stale: [], transfer: [], recalled: [], notes: [], tokens: 0, latencyMs: 1, memoryUsed: true, trace: [] }, 'failed');
    await agent.record({ ...INC, signatureId: 'oom-kill', serviceId: 'search-indexer' }, { incident: { ...INC, signatureId: 'oom-kill', serviceId: 'search-indexer' }, action: 'raise_memory_limit', reason: 'verified', source: 'policy', confidence: 0.9, banned: [], proven: [], stale: [], transfer: [], recalled: [], notes: [], tokens: 0, latencyMs: 1, memoryUsed: true, trace: [] }, 'worked');
    const { text } = await agent.lessons();
    expect(text).toContain('2 remembered outcomes');
  });
});
