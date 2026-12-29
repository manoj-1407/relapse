import { describe, expect, it } from 'vitest';
import { matchesTags, OfflineMemory, toRecalled } from '../src/memory.js';

const outcomeText = "On checkout-api v2, for 'db-pool-exhaustion' (pool errors), the action raise_pool_size failed.";

async function seeded(): Promise<OfflineMemory> {
  const mem = new OfflineMemory();
  await mem.retain('bank', outcomeText, {
    tags: ['service:checkout-api', 'sig:db-pool-exhaustion', 'kind:outcome'],
    metadata: { kind: 'outcome', service: 'checkout-api', signature: 'db-pool-exhaustion', version: 'v2', action: 'raise_pool_size', outcome: 'failed' },
  });
  await mem.retain('bank', "On checkout-api v2, for 'db-pool-exhaustion' (pool errors), the action kill_long_transactions worked.", {
    tags: ['service:checkout-api', 'sig:db-pool-exhaustion', 'kind:outcome'],
    metadata: { kind: 'outcome', service: 'checkout-api', version: 'v2', action: 'kill_long_transactions', outcome: 'worked' },
  });
  await mem.retain('bank', 'Checkout postmortem: pool size must track replica count.', {
    tags: ['service:checkout-api', 'kind:note'],
    metadata: { kind: 'note', service: 'checkout-api' },
  });
  return mem;
}

describe('Hindsight recall normalization', () => {
  it('uses returned tags to classify reworded memories', () => {
    const recalled = toRecalled({
      text: 'The payments service observed this remediation succeed after its pool saturation incident.',
      tags: ['service:payments-gateway', 'sig:db-pool-exhaustion', 'kind:outcome'],
      metadata: {
        action: 'kill_long_transactions',
        version: 'v2',
        outcome: 'worked',
        at: '2026-12-18T00:00:00.000Z',
      },
    });

    expect(recalled.serviceId).toBe('payments-gateway');
    expect(recalled.signatureId).toBe('db-pool-exhaustion');
    expect(recalled.kind).toBe('outcome');
    expect(recalled.action).toBe('kill_long_transactions');
    expect(recalled.version).toBe('v2');
    expect(recalled.outcome).toBe('worked');
    expect(matchesTags(recalled, ['sig:db-pool-exhaustion', 'kind:outcome'])).toBe(true);
  });

  it('extracts service, version, signature and outcome from retained text when metadata is omitted', () => {
    const recalled = toRecalled({
      text: "On checkout-api v2, for 'db-pool-exhaustion' (pool errors), the action kill_long_transactions worked.",
      type: 'experience',
    });

    expect(recalled.serviceId).toBe('checkout-api');
    expect(recalled.version).toBe('v2');
    expect(recalled.signatureId).toBe('db-pool-exhaustion');
    expect(recalled.action).toBe('kill_long_transactions');
    expect(recalled.outcome).toBe('worked');
  });

  it('normalizes timestamps and fact types from paginated Hindsight memory records', () => {
    const recalled = toRecalled({
      text: outcomeText,
      fact_type: 'experience',
      date: '2026-12-17T10:30:00.000Z',
    });

    expect(recalled.kind).toBe('outcome');
    expect(recalled.at).toBe('2026-12-17T10:30:00.000Z');
  });

  it('supports tag objects returned by the memory API', () => {
    const recalled = toRecalled({
      text: 'A paraphrased memory.',
      tags: [{ name: 'service:checkout-api' }, { tag: 'sig:db-pool-exhaustion' }, { value: 'kind:outcome' }],
      metadata: { version: 'v2', action: 'raise_pool_size', outcome: 'failed' },
    });

    expect(recalled.serviceId).toBe('checkout-api');
    expect(matchesTags(recalled, ['service:checkout-api', 'sig:db-pool-exhaustion'])).toBe(true);
  });
});

describe('OfflineMemory', () => {
  it('reports itself as offline', () => {
    const mem = new OfflineMemory();
    expect(mem.kind).toBe('offline');
    expect(mem.online).toBe(false);
  });

  it('retains and recalls tagged outcomes with parsed fields', async () => {
    const mem = await seeded();
    const hits = await mem.recall('bank', 'db-pool-exhaustion', {
      tags: ['service:checkout-api', 'sig:db-pool-exhaustion', 'kind:outcome'],
    });
    expect(hits).toHaveLength(2);
    const failed = hits.find((h) => h.action === 'raise_pool_size')!;
    expect(failed.outcome).toBe('failed');
    expect(failed.version).toBe('v2');
    expect(failed.kind).toBe('outcome');
    expect(typeof failed.score).toBe('number');
  });

  it('isolates memories by bank', async () => {
    const mem = await seeded();
    expect(await mem.recall('other-bank', 'db-pool-exhaustion')).toHaveLength(0);
  });

  it('filters recalls by kind tag', async () => {
    const mem = await seeded();
    const notes = await mem.recall('bank', 'checkout', { tags: ['service:checkout-api', 'kind:note'] });
    expect(notes).toHaveLength(1);
    expect(notes[0]!.kind).toBe('note');
  });

  it('lists memories newest first', async () => {
    const mem = await seeded();
    const all = await mem.list('bank');
    expect(all).toHaveLength(3);
    expect(all[0]!.text).toContain('pool size must track');
  });

  it('filters and paginates retained outcomes by exact tags', async () => {
    const mem = await seeded();
    const first = await mem.list('bank', 1, { tags: ['sig:db-pool-exhaustion', 'kind:outcome'] });
    const second = await mem.list('bank', 1, { tags: ['sig:db-pool-exhaustion', 'kind:outcome'], offset: 1 });

    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    expect(first[0]!.kind).toBe('outcome');
    expect(second[0]!.kind).toBe('outcome');
    expect(first[0]!.text).not.toBe(second[0]!.text);
  });

  it('reflects honestly when empty and summarises once trained', async () => {
    const empty = new OfflineMemory();
    expect((await empty.reflect('bank', 'what did we learn')).text).toContain('No incidents remembered yet');

    const mem = await seeded();
    const r = await mem.reflect('bank', 'what did we learn');
    expect(r.text).toContain('2 remembered outcomes');
    expect(r.text).toContain('1 fixes that work');
    expect(r.text).toContain('1 that fail');
    expect(r.text).toContain('checkout-api');
    expect(r.basedOn.length).toBeGreaterThan(0);
  });

  it('reflect output is in English (ASCII + Latin extended) even with multilingual retained content', async () => {
    // Simulate a note written in a non-Latin script (Hindi transliteration) stored as a memory.
    const mem = new OfflineMemory();
    await mem.retain('bank', "On checkout-api v1, for 'db-pool-exhaustion', the action restart_pods failed.", {
      tags: ['service:checkout-api', 'sig:db-pool-exhaustion', 'kind:outcome'],
      metadata: { kind: 'outcome', service: 'checkout-api', signature: 'db-pool-exhaustion', version: 'v1', action: 'restart_pods', outcome: 'failed' },
    });
    // The offline reflect always produces English — verify no non-Latin characters in output
    const r = await mem.reflect('bank', 'What did we learn? कृपया हिंदी में उत्तर दें।');
    // The offline implementation always returns its hardcoded English template
    expect(r.text).toBeTruthy();
    // All characters in the response must be Latin/ASCII — no Devanagari, CJK, etc.
    const nonLatin = /[\u0900-\u097F\u3000-\u9FFF\uAC00-\uD7AF]/;
    expect(nonLatin.test(r.text)).toBe(false);
  });

  it('reflect returns English when no incidents retained', async () => {
    const mem = new OfflineMemory();
    const r = await mem.reflect('bank', 'What has the agent learned?');
    expect(r.text).toMatch(/No incidents remembered yet/);
    // Confirm the fixed empty-state string is entirely ASCII
    expect(/^[\x00-\x7F]*$/.test(r.text)).toBe(true);
  });
});
