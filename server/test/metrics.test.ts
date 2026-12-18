import { describe, expect, it } from 'vitest';
import { accumulate, emptyMetrics, finalize, series } from '../src/metrics.js';
import { baseDecision, mkResult } from './util.js';

describe('metrics', () => {
  it('starts empty', () => {
    expect(emptyMetrics()).toEqual({
      incidents: 0,
      ok: 0,
      bad: 0,
      pages: 0,
      mttrMin: 0,
      tokens: 0,
      memoryHits: 0,
      firstTrySuccess: 0,
      repeatMistakes: 0,
      memoryHitRate: 0,
    });
  });

  it('accumulates outcomes, pages, mttr, tokens and memory hits', () => {
    const m = emptyMetrics();
    accumulate(m, mkResult({ ok: true, mttrMin: 3, decision: baseDecision({ tokens: 5, memoryUsed: true }) }));
    accumulate(
      m,
      mkResult({
        ok: false,
        mttrMin: 20,
        verdict: 'paged',
        paged: true,
        repeatedMistake: true,
        decision: baseDecision({ tokens: 2, memoryUsed: true }),
      }),
    );
    accumulate(m, mkResult({ ok: false, mttrMin: 30, verdict: 'bad', decision: baseDecision({ tokens: 0, memoryUsed: false }) }));
    finalize(m);

    expect(m.incidents).toBe(3);
    expect(m.ok).toBe(1);
    expect(m.bad).toBe(1); // only the 'bad' verdict counts
    expect(m.pages).toBe(1);
    expect(m.mttrMin).toBe(53);
    expect(m.tokens).toBe(7);
    expect(m.memoryHits).toBe(2);
    expect(m.repeatMistakes).toBe(1);
    expect(m.firstTrySuccess).toBeCloseTo(1 / 3);
    expect(m.memoryHitRate).toBeCloseTo(2 / 3);
  });

  it('does not divide by zero on an empty run', () => {
    const m = finalize(emptyMetrics());
    expect(m.firstTrySuccess).toBe(0);
    expect(m.memoryHitRate).toBe(0);
  });

  it('builds a cumulative + rolling-success series', () => {
    const s = series(
      [
        mkResult({ index: 1, ok: true, mttrMin: 2 }),
        mkResult({ index: 2, ok: false, mttrMin: 3 }),
        mkResult({ index: 3, ok: true, mttrMin: 4 }),
      ],
      2,
    );
    expect(s.map((p) => p.cumulativeMttr)).toEqual([2, 5, 9]);
    expect(s.map((p) => p.index)).toEqual([1, 2, 3]);
    expect(s[0]!.rollingSuccess).toBe(1);
    expect(s[1]!.rollingSuccess).toBeCloseTo(0.5);
    expect(s[2]!.rollingSuccess).toBeCloseTo(0.5);
  });
});
