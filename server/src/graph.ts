import type { LedgerRow } from './ledger.js';

export interface GraphNode {
  id: string;
  label: string;
  type: 'service' | 'signature' | 'action';
  weight: number;
  good: number;
  bad: number;
}

export interface GraphLink {
  source: string;
  target: string;
  outcome: 'worked' | 'failed';
  count: number;
}

/** Build a memory graph (services → signatures → actions) from the exact ledger. */
export function buildGraph(rows: LedgerRow[]): { nodes: GraphNode[]; links: GraphLink[] } {
  const nodes = new Map<string, GraphNode>();
  const links = new Map<string, GraphLink>();

  const node = (id: string, label: string, type: GraphNode['type']): GraphNode => {
    let n = nodes.get(id);
    if (!n) {
      n = { id, label, type, weight: 0, good: 0, bad: 0 };
      nodes.set(id, n);
    }
    return n;
  };

  const link = (source: string, target: string, outcome: 'worked' | 'failed'): void => {
    const key = `${source}->${target}:${outcome}`;
    const existing = links.get(key);
    if (existing) existing.count += 1;
    else links.set(key, { source, target, outcome, count: 1 });
  };

  for (const r of rows) {
    const svc = node(`svc:${r.serviceId}`, r.serviceId, 'service');
    const sig = node(`sig:${r.signatureId}`, r.signatureId, 'signature');
    const act = node(`act:${r.action}`, r.action, 'action');
    svc.weight += 1;
    sig.weight += 1;
    act.weight += 1;
    if (r.outcome === 'worked') act.good += 1;
    else act.bad += 1;
    link(svc.id, sig.id, r.outcome);
    link(sig.id, act.id, r.outcome);
  }

  return { nodes: [...nodes.values()], links: [...links.values()] };
}
