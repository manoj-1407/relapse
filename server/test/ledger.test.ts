import { describe, expect, it } from 'vitest';
import { Ledger } from '../src/ledger.js';

describe('Ledger', () => {
  it('appends rows with sequential ids', () => {
    const l = new Ledger();
    const a = l.add({ serviceId: 'a', signatureId: 's', version: 'v1', action: 'x', outcome: 'worked', at: 't1' });
    const b = l.add({ serviceId: 'a', signatureId: 's', version: 'v2', action: 'y', outcome: 'failed', at: 't2' });
    expect(a.id).toBe('mem_00001');
    expect(b.id).toBe('mem_00002');
    expect(a.tier).toBe('experience');
  });

  it('filters history by service, signature and optional version', () => {
    const l = new Ledger();
    l.add({ serviceId: 'a', signatureId: 's', version: 'v1', action: 'x', outcome: 'worked', at: 't1' });
    l.add({ serviceId: 'a', signatureId: 's', version: 'v2', action: 'y', outcome: 'failed', at: 't2' });
    l.add({ serviceId: 'b', signatureId: 's', version: 'v1', action: 'x', outcome: 'failed', at: 't3' });

    expect(l.size).toBe(3);
    expect(l.history('a', 's')).toHaveLength(2);
    expect(l.history('a', 's', 'v1')).toHaveLength(1);
    expect(l.history('a', 's', 'v9')).toHaveLength(0);
    expect(l.all()).toHaveLength(3);
  });

  it('finds the same signature+version across other services', () => {
    const l = new Ledger();
    l.add({ serviceId: 'checkout-api', signatureId: 's', version: 'v2', action: 'x', outcome: 'failed', at: 't1' });
    l.add({ serviceId: 'payments-gateway', signatureId: 's', version: 'v2', action: 'x', outcome: 'worked', at: 't2' });
    l.add({ serviceId: 'inventory-api', signatureId: 's', version: 'v1', action: 'x', outcome: 'worked', at: 't3' });

    const cross = l.crossService('s', 'v2', 'checkout-api');
    expect(cross).toHaveLength(1);
    expect(cross[0]!.serviceId).toBe('payments-gateway');
  });

  it('clears everything', () => {
    const l = new Ledger();
    l.add({ serviceId: 'a', signatureId: 's', version: 'v1', action: 'x', outcome: 'worked', at: 't1' });
    l.clear();
    expect(l.size).toBe(0);
    expect(l.all()).toEqual([]);
    expect(l.add({ serviceId: 'a', signatureId: 's', version: 'v1', action: 'x', outcome: 'worked', at: 't1' }).id).toBe('mem_00001');
  });
});
