import { describe, expect, it } from 'vitest';
import { OfflineMemory, type RetainOptions } from '../src/memory.js';
import {
  DEFAULT_ASSUMPTIONS,
  loadSampleExport,
  parseCsv,
  parseIncidentExport,
  renderReplayMarkdown,
  replayIncidents,
  type ReplayRecord,
  type ReplayReport,
} from '../src/replay.js';

const rec = (
  at: string,
  serviceId: string,
  signatureId: string,
  version: string,
  action: string,
  outcome: 'worked' | 'failed',
  symptom = '',
): ReplayRecord => ({ at, serviceId, signatureId, version, action, outcome, symptom });

const row = (report: ReplayReport, i: number) => {
  const found = report.rows[i];
  if (!found) throw new Error(`no row ${i}`);
  return found;
};

/** An OfflineMemory that remembers every retained string, so redaction is testable. */
class RecordingMemory extends OfflineMemory {
  readonly retained: string[] = [];
  override async retain(bankId: string, text: string, opts?: RetainOptions): Promise<void> {
    this.retained.push(text);
    return super.retain(bankId, text, opts);
  }
}

describe('parseIncidentExport', () => {
  it('reads a CSV, honouring quoted commas and escaped quotes', () => {
    const csv = [
      'at,serviceId,signatureId,version,action,outcome,symptom',
      '2026-01-01T00:00:00Z,checkout,db-pool,v1,restart,failed,"pool exhausted, 3 retries"',
      '2026-01-01T00:05:00Z,checkout,db-pool,v1,raise_pool,worked,"says ""hi"" now"',
    ].join('\n');
    const table = parseCsv(csv);
    expect(table).toHaveLength(3);
    const { records, errors } = parseIncidentExport({ csv });
    expect(errors).toEqual([]);
    expect(records).toHaveLength(2);
    expect(records[0]?.symptom).toBe('pool exhausted, 3 retries');
    expect(records[1]?.symptom).toBe('says "hi" now');
    expect(records[0]?.at).toBe('2026-01-01T00:00:00.000Z');
  });

  it('accepts a JSON array and normalises aliased column names', () => {
    const { records, errors } = parseIncidentExport({
      rows: [{ time: '2026-01-02', service: 'svc', problem: 'sig', release: 'v1', fix: 'restart', result: 'failed' }],
    });
    expect(errors).toEqual([]);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ serviceId: 'svc', signatureId: 'sig', version: 'v1', action: 'restart', outcome: 'failed' });
  });

  it('reports per-row errors with line numbers and keeps the good rows', () => {
    const csv = [
      'at,serviceId,signatureId,version,action,outcome',
      '2026-01-01T00:00:00Z,svc,sig,v1,restart,failed',
      '2026-01-01T00:01:00Z,svc,sig,,restart,failed', // row 3: no version
      '2026-01-01T00:02:00Z,svc,sig,v1,restart,maybe', // row 4: bad outcome
    ].join('\n');
    const { records, errors } = parseIncidentExport({ csv });
    expect(records).toHaveLength(1);
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain('row 3');
    expect(errors[0]).toContain('version');
    expect(errors[1]).toContain('row 4');
    expect(errors[1]).toContain('worked or failed');
  });

  it('explains how to call it when neither csv nor rows is given', () => {
    const { records, errors } = parseIncidentExport({});
    expect(records).toEqual([]);
    expect(errors[0]).toContain('csv');
  });
});

describe('replayIncidents', () => {
  it('blocks a repeated failure, and lets a first-time failure through', async () => {
    const report = await replayIncidents({
      source: 'upload',
      memory: new OfflineMemory(),
      records: [
        rec('2026-01-01T00:00:00Z', 'checkout', 'db-pool', 'v1', 'restart', 'failed'),
        rec('2026-01-01T00:10:00Z', 'checkout', 'db-pool', 'v1', 'restart', 'failed'),
        rec('2026-01-01T00:20:00Z', 'checkout', 'db-pool', 'v1', 'raise_pool', 'worked'),
      ],
    });
    expect(report.rows).toHaveLength(3);
    // First failure: unknown action, no evidence — allowed, and not preventable.
    expect(row(report, 0).wouldBlock).toBe(false);
    expect(row(report, 0).prevented).toBe(false);
    // Second failure: the guard has seen this exact action fail on this version.
    expect(row(report, 1).verdict).toBe('block');
    expect(row(report, 1).repeat).toBe(true);
    expect(row(report, 1).prevented).toBe(true);
    // First-time success: allowed.
    expect(row(report, 2).wouldBlock).toBe(false);

    expect(report.totals).toMatchObject({ attempts: 3, failures: 2, successes: 1, repeats: 1, wouldBlock: 1, prevented: 1, falseAlarm: 0, newFailures: 1 });
    expect(report.totals.guardPrecision).toBe(1);
  });

  it('calls a working fix the guard stops a false alarm, not a saving', async () => {
    const report = await replayIncidents({
      source: 'upload',
      memory: new OfflineMemory(),
      records: [
        rec('2026-01-01T00:00:00Z', 'svc', 'sig', 'v1', 'restart', 'failed'),
        rec('2026-01-01T00:10:00Z', 'svc', 'sig', 'v1', 'restart', 'worked'),
      ],
    });
    expect(row(report, 1).wouldBlock).toBe(true);
    expect(row(report, 1).falseAlarm).toBe(true);
    expect(row(report, 1).prevented).toBe(false);
    expect(report.totals.prevented).toBe(0);
    expect(report.totals.falseAlarm).toBe(1);
    expect(report.totals.guardPrecision).toBe(0);
    expect(report.savings.engineerMinutes).toBe(0);
  });

  it('treats last version\'s working fix as stale on the new version', async () => {
    const report = await replayIncidents({
      source: 'upload',
      memory: new OfflineMemory(),
      records: [
        rec('2026-01-01T00:00:00Z', 'checkout', 'db-pool', 'v1', 'raise_pool', 'worked'),
        rec('2026-02-01T00:00:00Z', 'checkout', 'db-pool', 'v2', 'raise_pool', 'worked'),
      ],
    });
    expect(row(report, 1).verdict).toBe('stale');
    expect(row(report, 1).wouldBlock).toBe(true);
    // It ran anyway and worked: an honest false alarm, not a prevented failure.
    expect(row(report, 1).falseAlarm).toBe(true);
    expect(report.totals.prevented).toBe(0);
  });

  it('escalates once three distinct actions have failed on the version', async () => {
    const report = await replayIncidents({
      source: 'upload',
      memory: new OfflineMemory(),
      records: [
        rec('2026-01-01T00:00:00Z', 'svc', 'sig', 'v1', 'a1', 'failed'),
        rec('2026-01-01T00:01:00Z', 'svc', 'sig', 'v1', 'a2', 'failed'),
        rec('2026-01-01T00:02:00Z', 'svc', 'sig', 'v1', 'a3', 'failed'),
        rec('2026-01-01T00:03:00Z', 'svc', 'sig', 'v1', 'a4', 'failed'),
      ],
    });
    expect(row(report, 0).wouldBlock).toBe(false);
    expect(row(report, 3).verdict).toBe('escalate');
    expect(row(report, 3).prevented).toBe(true);
    expect(report.totals.newFailures).toBe(3);
    expect(report.totals.prevented).toBe(1);
  });

  it('applies the supplied assumptions to the savings, and returns them in the report', async () => {
    const report = await replayIncidents({
      source: 'upload',
      memory: new OfflineMemory(),
      assumptions: { minutesPerAttempt: 30, hourlyCost: 120 },
      records: [
        rec('2026-01-01T00:00:00Z', 'svc', 'sig', 'v1', 'restart', 'failed'),
        rec('2026-01-01T00:10:00Z', 'svc', 'sig', 'v1', 'restart', 'failed'),
      ],
    });
    expect(report.assumptions).toMatchObject({ minutesPerAttempt: 30, hourlyCost: 120, currency: 'USD' });
    expect(report.savings.engineerMinutes).toBe(30);
    expect(report.savings.engineerHours).toBe(0.5);
    expect(report.savings.cost).toBe(60);
  });

  it('redacts secrets in a symptom before they reach memory', async () => {
    const memory = new RecordingMemory();
    await replayIncidents({
      source: 'upload',
      memory,
      records: [rec('2026-01-01T00:00:00Z', 'svc', 'sig', 'v1', 'restart', 'failed', 'page oncall@example.com with token sk-abcdefghijklmnopqrstuvwx')],
    });
    const all = memory.retained.join('\n');
    expect(all).not.toContain('oncall@example.com');
    expect(all).not.toContain('sk-abcdefghijklmnopqrstuvwx');
    expect(all).toContain('<redacted:email>');
  });

  it('is deterministic: two runs of the same history match', async () => {
    const records = [
      rec('2026-01-01T00:00:00Z', 'checkout', 'db-pool', 'v1', 'restart', 'failed'),
      rec('2026-01-01T00:10:00Z', 'checkout', 'db-pool', 'v1', 'restart', 'failed'),
      rec('2026-01-01T00:20:00Z', 'checkout', 'db-pool', 'v1', 'raise_pool', 'worked'),
    ];
    const a = await replayIncidents({ source: 'upload', memory: new OfflineMemory(), records });
    const b = await replayIncidents({ source: 'upload', memory: new OfflineMemory(), records });
    const strip = (r: ReplayReport) => ({ ...r, generatedAt: 'fixed' });
    expect(JSON.stringify(strip(a))).toBe(JSON.stringify(strip(b)));
  });

  it('flags services that failed with no working fix on any version', async () => {
    const report = await replayIncidents({
      source: 'upload',
      memory: new OfflineMemory(),
      records: [
        rec('2026-01-01T00:00:00Z', 'stuck', 'sig', 'v1', 'restart', 'failed'),
        rec('2026-01-01T00:10:00Z', 'fixed', 'sig', 'v1', 'restart', 'failed'),
        rec('2026-01-01T00:20:00Z', 'fixed', 'sig', 'v1', 'raise_pool', 'worked'),
      ],
    });
    expect(report.servicesWithoutRunbook).toEqual(['stuck']);
  });
});

describe('renderReplayMarkdown', () => {
  it('produces the one-page sales artifact', async () => {
    const report = await replayIncidents({
      source: 'sample',
      memory: new OfflineMemory(),
      records: [
        rec('2026-01-01T00:00:00Z', 'checkout', 'db-pool', 'v1', 'restart', 'failed'),
        rec('2026-01-01T00:10:00Z', 'checkout', 'db-pool', 'v1', 'restart', 'failed'),
      ],
    });
    const md = renderReplayMarkdown(report);
    expect(md).toContain('# Relapse — counterfactual replay');
    expect(md).toContain('Failures the guard would have stopped');
    expect(md).toContain('## By service');
    expect(md).toContain('| Action | Failures | Repeated | Prevented |');
    expect(md).toContain('bundled sample dataset, not your data');
  });
});

describe('DEFAULT_ASSUMPTIONS', () => {
  it('states the documented defaults', () => {
    expect(DEFAULT_ASSUMPTIONS).toEqual({ minutesPerAttempt: 15, hourlyCost: 90, currency: 'USD' });
  });
});

describe('bundled sample dataset', () => {
  it('ships and parses cleanly into a reproducible counterfactual', () => {
    const sample = loadSampleExport();
    if (!sample) throw new Error('expected a bundled sample export');
    const { records, errors } = parseIncidentExport(sample);
    expect(errors).toEqual([]);
    expect(records.length).toBeGreaterThanOrEqual(30);
    // The sample spans multiple versions of one service, so version scoping matters.
    expect(records.filter((r) => r.serviceId === 'checkout-api').length).toBeGreaterThan(5);
  });
});
