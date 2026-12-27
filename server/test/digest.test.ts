import { describe, expect, it } from 'vitest';
import { buildDigest, renderDigestMarkdown, slackText } from '../src/digest.js';
import type { LedgerRow, Provenance } from '../src/ledger.js';
import type { DomainTotals, BenchTotals, RepeatBenchResult } from '../src/repeatbench.js';
import type { Outcome } from '../src/types.js';

const NOW = Date.parse('2026-06-01T00:00:00.000Z');

let seq = 0;
function row(partial: Partial<LedgerRow> & { at: string }): LedgerRow {
  seq += 1;
  const provenance: Provenance = { recordedBy: 'incident-engine', source: 'ingest', redactions: 0 };
  return {
    id: partial.id ?? `mem_${seq}`,
    serviceId: partial.serviceId ?? 'checkout-api',
    signatureId: partial.signatureId ?? 'db-pool-exhaustion',
    version: partial.version ?? 'v1',
    action: partial.action ?? 'raise_pool_size',
    outcome: (partial.outcome ?? 'worked') as Outcome,
    at: partial.at,
    provenance,
  };
}

const at = (iso: string): string => new Date(Date.parse(iso)).toISOString();

function totals(partial: Partial<BenchTotals> = {}): BenchTotals {
  const domain: DomainTotals = { episodes: 0, resolved: 0, attempts: 0, repeatedMistakes: 0, staleErrors: 0, poisonedNotes: 0, poisonFollowed: 0 };
  return {
    scenarios: 0,
    episodes: 0,
    resolved: 0,
    handedOff: 0,
    exhausted: 0,
    attempts: 0,
    repeatedMistakes: 0,
    staleErrors: 0,
    poisonedNotes: 0,
    poisonFollowed: 0,
    byDomain: { sre: { ...domain }, coding: { ...domain }, ci: { ...domain } },
    ...partial,
  };
}

function leaderboard(): RepeatBenchResult {
  return {
    generatedAt: '2026-05-31T12:00:00.000Z',
    memoryBackend: 'offline',
    scenarioCount: 42,
    agents: [
      { agent: 'stateless', label: 'Stateless (no memory)', totals: totals({ episodes: 111, repeatedMistakes: 105, staleErrors: 9, poisonedNotes: 24, poisonFollowed: 0 }), scenarios: [], extra: {} },
      { agent: 'relapse-guard', label: 'Relapse guard', totals: totals({ episodes: 111, repeatedMistakes: 0, staleErrors: 0, poisonedNotes: 24, poisonFollowed: 0 }), scenarios: [], extra: {} },
    ],
  };
}

describe('weekly digest', () => {
  it('is empty but well-formed when nothing is retained', () => {
    const digest = buildDigest({ rows: [], now: NOW });
    expect(digest.ledgerRows).toBe(0);
    expect(digest.from).toBeNull();
    expect(digest.to).toBeNull();
    expect(digest.totals).toEqual({ services: 0, worked: 0, failed: 0, staleFixes: 0 });
    expect(digest.scorecard).toEqual([]);
    expect(digest.topFailingActions).toEqual([]);
    expect(digest.servicesWithoutRunbook).toEqual([]);
    expect(digest.repeatPrevention.source).toBe('none');
    expect(renderDigestMarkdown(digest)).toMatch(/no outcomes retained yet/i);
  });

  it('ranks top failing actions and resolves their catalogue labels', () => {
    const rows = [
      row({ action: 'restart_pods', outcome: 'failed', at: at('2026-05-01T00:00:00Z') }),
      row({ serviceId: 'auth-service', action: 'restart_pods', outcome: 'failed', at: at('2026-05-02T00:00:00Z') }),
      row({ action: 'rollback_deploy', outcome: 'failed', at: at('2026-05-03T00:00:00Z') }),
      row({ action: 'mystery_fix', outcome: 'failed', at: at('2026-05-04T00:00:00Z') }),
      row({ action: 'raise_pool_size', outcome: 'worked', at: at('2026-05-05T00:00:00Z') }),
    ];
    const digest = buildDigest({ rows, now: NOW });
    expect(digest.topFailingActions[0]).toMatchObject({ action: 'restart_pods', failures: 2, risk: 'medium' });
    expect(digest.topFailingActions[0]?.services).toEqual(['auth-service', 'checkout-api']);
    const unknown = digest.topFailingActions.find((entry) => entry.action === 'mystery_fix');
    expect(unknown).toMatchObject({ label: 'mystery_fix', risk: null });
    expect(digest.totals.worked).toBe(1);
    expect(digest.totals.failed).toBe(4);
  });

  it('flags a working fix that predates a later deploy', () => {
    const rows = [
      row({ action: 'raise_pool_size', version: 'v1', outcome: 'worked', at: at('2026-05-01T00:00:00Z') }),
      row({ action: 'kill_long_transactions', version: 'v2', outcome: 'worked', at: at('2026-05-10T00:00:00Z') }),
    ];
    const digest = buildDigest({ rows, now: NOW });
    expect(digest.staleAfterDeploy).toHaveLength(1);
    expect(digest.staleAfterDeploy[0]).toMatchObject({ serviceId: 'checkout-api', action: 'raise_pool_size', recordedVersion: 'v1', currentVersion: 'v2' });
    expect(digest.totals.staleFixes).toBe(1);
    expect(digest.scorecard[0]?.staleAfterDeploy).toBe(1);
  });

  it('lists services with failures but no verified working fix', () => {
    const rows = [
      row({ serviceId: 'checkout-api', action: 'raise_pool_size', outcome: 'worked', at: at('2026-05-01T00:00:00Z') }),
      row({ serviceId: 'auth-service', action: 'restart_pods', outcome: 'failed', at: at('2026-05-02T00:00:00Z') }),
    ];
    const digest = buildDigest({ rows, now: NOW });
    expect(digest.servicesWithoutRunbook).toEqual(['auth-service']);
    expect(digest.scorecard.find((s) => s.serviceId === 'checkout-api')?.hasVerifiedRunbook).toBe(true);
    expect(digest.scorecard.find((s) => s.serviceId === 'auth-service')?.hasVerifiedRunbook).toBe(false);
  });

  it('scores each service from real counters', () => {
    const rows = [
      row({ serviceId: 'checkout-api', action: 'raise_pool_size', outcome: 'worked', at: at('2026-05-01T00:00:00Z') }),
      row({ id: 'mem_re', serviceId: 'checkout-api', action: 'raise_pool_size', outcome: 'worked', at: at('2026-05-02T00:00:00Z') }),
      row({ serviceId: 'checkout-api', action: 'restart_pods', outcome: 'failed', at: at('2026-05-03T00:00:00Z') }),
    ];
    const digest = buildDigest({ rows, now: NOW, reverified: new Map([['mem_re', at('2026-05-20T00:00:00Z')]]) });
    const score = digest.scorecard.find((s) => s.serviceId === 'checkout-api');
    expect(score).toMatchObject({ recorded: 3, worked: 2, failed: 1, verifiedFixes: 1, reverified: 1, tier: 'critical' });
    expect(score?.successRate).toBeCloseTo(0.6667, 3);
    expect(score?.lastActivity).toBe(at('2026-05-03T00:00:00Z'));
  });

  it('derives repeat prevention from the committed benchmark', () => {
    const digest = buildDigest({ rows: [], now: NOW, leaderboard: leaderboard() });
    expect(digest.repeatPrevention).toMatchObject({
      source: 'repeatbench',
      episodes: 111,
      repeatedMistakesPrevented: 105,
      staleFixesPrevented: 9,
      poisonedNotesResisted: 24,
      harmReduction: 114,
    });
    expect(digest.repeatPrevention.baseline).toMatch(/Stateless/);
  });

  it('treats a missing benchmark as no prevention data, never a guess', () => {
    const digest = buildDigest({ rows: [row({ at: at('2026-05-01T00:00:00Z') })], now: NOW, leaderboard: null });
    expect(digest.repeatPrevention.source).toBe('none');
    expect(digest.repeatPrevention.repeatedMistakesPrevented).toBe(0);
    expect(renderDigestMarkdown(digest)).toMatch(/no repeatbench run has been published/i);
  });

  it('renders every required section and a concise Slack form', () => {
    const rows = [
      row({ action: 'raise_pool_size', version: 'v1', outcome: 'worked', at: at('2026-05-01T00:00:00Z') }),
      row({ action: 'restart_pods', version: 'v2', outcome: 'failed', at: at('2026-05-10T00:00:00Z') }),
    ];
    const digest = buildDigest({ rows, now: NOW, leaderboard: leaderboard() });
    const md = renderDigestMarkdown(digest);
    expect(md).toMatch(/## Repeat mistakes prevented/);
    expect(md).toMatch(/## Top failing actions/);
    expect(md).toMatch(/## Fixes gone stale after deploys/);
    expect(md).toMatch(/## Services with no verified runbook/);
    expect(md).toMatch(/## Service reliability scorecard/);

    const slack = slackText(digest);
    expect(slack).toMatch(/Relapse weekly digest/);
    expect(slack).toMatch(/Repeat mistakes prevented: 105/);
    expect(slack).toMatch(/Top failing action: restart_pods \(1\)/);
  });
});
