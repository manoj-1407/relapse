import { describe, expect, it } from 'vitest';
import type { LedgerRow, MemorySource, Provenance } from '../src/ledger.js';
import { DEFAULT_DECAY_DAYS, buildLifecycle, decayDaysFromEnv, findContradictions } from '../src/lifecycle.js';
import type { Outcome } from '../src/types.js';

const DAY = 86_400_000;
const NOW = Date.parse('2026-06-01T00:00:00.000Z');

let seq = 0;
function row(partial: Partial<LedgerRow> & { at: string }, provenance?: Partial<Provenance>): LedgerRow {
  seq += 1;
  return {
    id: partial.id ?? `mem_${seq}`,
    serviceId: partial.serviceId ?? 'checkout-api',
    signatureId: partial.signatureId ?? 'db-pool-exhaustion',
    version: partial.version ?? 'v2',
    action: partial.action ?? 'raise_pool_size',
    outcome: (partial.outcome ?? 'worked') as Outcome,
    at: partial.at,
    provenance: {
      recordedBy: provenance?.recordedBy ?? 'incident-engine',
      source: (provenance?.source ?? 'ingest') as MemorySource,
      redactions: provenance?.redactions ?? 0,
    },
  };
}

const daysAgo = (days: number) => new Date(NOW - days * DAY).toISOString();

describe('memory lifecycle', () => {
  it('keeps a fresh belief verified', () => {
    const report = buildLifecycle([row({ at: daysAgo(2) })], { now: NOW, decayDays: 30 });
    expect(report.verified).toBe(1);
    expect(report.unverified).toBe(0);
    expect(report.entries[0]?.status).toBe('verified');
  });

  it('marks a belief older than the decay window unverified', () => {
    const report = buildLifecycle([row({ at: daysAgo(45) })], { now: NOW, decayDays: 30 });
    expect(report.unverified).toBe(1);
    expect(report.entries[0]?.status).toBe('unverified');
    expect(report.entries[0]?.reason).toMatch(/freshness window/i);
    expect(report.entries[0]?.ageDays).toBeGreaterThan(30);
  });

  it('marks a belief superseded by a later deploy unverified', () => {
    const older = row({ id: 'a', version: 'v1', at: daysAgo(3) });
    const newer = row({ id: 'b', version: 'v2', at: daysAgo(1), serviceId: 'checkout-api' });
    const report = buildLifecycle([older, newer], { now: NOW, decayDays: 30 });
    const v1 = report.entries.find((entry) => entry.id === 'a');
    const v2 = report.entries.find((entry) => entry.id === 'b');
    expect(v1?.status).toBe('unverified');
    expect(v1?.reason).toMatch(/later deploy/i);
    expect(v2?.status).toBe('verified');
  });

  it('a re-verification resets the freshness clock', () => {
    const old = row({ id: 'mem_old', at: daysAgo(80) });
    const stale = buildLifecycle([old], { now: NOW, decayDays: 30 });
    expect(stale.entries[0]?.status).toBe('unverified');

    const refreshed = buildLifecycle([old], { now: NOW, decayDays: 30, reverified: new Map([['mem_old', daysAgo(1)]]) });
    expect(refreshed.entries[0]?.status).toBe('verified');
    expect(refreshed.reverified).toBe(1);
    expect(refreshed.entries[0]?.reverifiedAt).toBe(daysAgo(1));
  });

  it('rolls up provenance: source counts and redactions', () => {
    const rows = [
      row({ at: daysAgo(1) }, { source: 'agent', recordedBy: 'sre-agent', redactions: 2 }),
      row({ at: daysAgo(1) }, { source: 'ingest', recordedBy: 'incident-engine', redactions: 0 }),
      row({ at: daysAgo(1) }, { source: 'human', recordedBy: 'operator', redactions: 1 }),
    ];
    const report = buildLifecycle(rows, { now: NOW });
    expect(report.bySource).toEqual({ agent: 1, human: 1, ingest: 1 });
    expect(report.totalRedactions).toBe(3);
    expect(report.entries.map((entry) => entry.recordedBy)).toContain('sre-agent');
  });

  it('finds a contradiction when an action both worked and failed on one version', () => {
    const rows = [
      row({ version: 'v2', action: 'restart_pods', outcome: 'worked', at: daysAgo(3) }),
      row({ version: 'v2', action: 'restart_pods', outcome: 'failed', at: daysAgo(1) }),
      row({ version: 'v2', action: 'raise_pool_size', outcome: 'worked', at: daysAgo(2) }),
    ];
    const contradictions = findContradictions(rows);
    expect(contradictions).toHaveLength(1);
    expect(contradictions[0]).toMatchObject({ action: 'restart_pods', worked: 1, failed: 1 });
    expect(contradictions[0]?.resolution).toMatch(/latest outcome/i);
  });

  it('does not flag agreement as a contradiction', () => {
    const rows = [
      row({ action: 'restart_pods', outcome: 'failed', at: daysAgo(3) }),
      row({ action: 'restart_pods', outcome: 'failed', at: daysAgo(1) }),
    ];
    expect(findContradictions(rows)).toEqual([]);
  });

  it('reads the decay window from the environment with a sane default', () => {
    expect(decayDaysFromEnv({} as NodeJS.ProcessEnv)).toBe(DEFAULT_DECAY_DAYS);
    expect(decayDaysFromEnv({ RELAPSE_DECAY_DAYS: '7' } as NodeJS.ProcessEnv)).toBe(7);
    expect(decayDaysFromEnv({ RELAPSE_DECAY_DAYS: 'nope' } as NodeJS.ProcessEnv)).toBe(DEFAULT_DECAY_DAYS);
  });
});
