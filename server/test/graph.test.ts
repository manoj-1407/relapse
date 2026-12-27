import { describe, expect, it } from 'vitest';
import { buildGraph } from '../src/graph.js';
import type { LedgerRow } from '../src/ledger.js';

const row = (over: Partial<LedgerRow>): LedgerRow => ({
  id: 'mem_00001',
  serviceId: 'checkout-api',
  signatureId: 'db-pool-exhaustion',
  version: 'v2',
  action: 'raise_pool_size',
  outcome: 'worked',
  at: 't',
  provenance: { recordedBy: 'incident-engine', source: 'ingest', redactions: 0 },
  ...over,
});

describe('buildGraph', () => {
  it('returns an empty graph for no rows', () => {
    expect(buildGraph([])).toEqual({ nodes: [], links: [] });
  });

  it('creates service -> signature -> action nodes and links', () => {
    const g = buildGraph([row({})]);
    expect(g.nodes).toHaveLength(3);
    expect(g.nodes.map((n) => n.type).sort()).toEqual(['action', 'service', 'signature']);

    const svc = g.nodes.find((n) => n.id === 'svc:checkout-api')!;
    const sig = g.nodes.find((n) => n.id === 'sig:db-pool-exhaustion')!;
    const act = g.nodes.find((n) => n.id === 'act:raise_pool_size')!;
    expect(svc.weight).toBe(1);
    expect(sig.weight).toBe(1);
    expect(act.good).toBe(1);
    expect(act.bad).toBe(0);

    expect(g.links.map((l) => `${l.source}->${l.target}:${l.outcome}`).sort()).toEqual([
      'sig:db-pool-exhaustion->act:raise_pool_size:worked',
      'svc:checkout-api->sig:db-pool-exhaustion:worked',
    ]);
  });

  it('aggregates repeated links and separates good from bad outcomes', () => {
    const g = buildGraph([
      row({ outcome: 'worked' }),
      row({ id: 'mem_00002', outcome: 'worked' }),
      row({ id: 'mem_00003', outcome: 'failed', action: 'restart_pods' }),
    ]);
    const act = g.nodes.find((n) => n.id === 'act:raise_pool_size')!;
    const bad = g.nodes.find((n) => n.id === 'act:restart_pods')!;
    expect(act.weight).toBe(2);
    expect(act.good).toBe(2);
    expect(bad.bad).toBe(1);

    const svcLink = g.links.find((l) => l.source === 'svc:checkout-api' && l.outcome === 'worked')!;
    expect(svcLink.count).toBe(2);
  });
});
