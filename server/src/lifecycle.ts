import type { LedgerRow, MemorySource } from './ledger.js';
import type { Outcome } from './types.js';

/**
 * Memory lifecycle: the part of memory that decays.
 *
 * A ban that was verified a year ago on `v1` should not silently constrain a
 * decision on `v3`. This module is the honesty layer over the exact ledger: it
 * marks beliefs that have aged out (or been superseded by a later deploy) as
 * `unverified` with a re-verify action, surfaces contradictions the judge would
 * otherwise resolve silently, and rolls up provenance for every row. Pure and
 * deterministic, so it runs the same offline as live.
 */

const DAY_MS = 86_400_000;

/** How long a verified belief stays fresh without a re-verification. */
export const DEFAULT_DECAY_DAYS = 30;

export type LifecycleStatus = 'verified' | 'unverified';

export interface LifecycleEntry {
  id: string;
  serviceId: string;
  signatureId: string;
  version: string;
  action: string;
  outcome: Outcome;
  at: string;
  /** Age in days from the later of the recorded time and any re-verification. */
  ageDays: number;
  status: LifecycleStatus;
  reason: string;
  recordedBy: string;
  source: MemorySource;
  redactions: number;
  /** Set when an operator has re-confirmed this belief. */
  reverifiedAt?: string;
}

export interface Contradiction {
  serviceId: string;
  signatureId: string;
  version: string;
  action: string;
  worked: number;
  failed: number;
  firstAt: string;
  lastAt: string;
  /** What the decision policy would do with this, for transparency. */
  resolution: string;
}

export interface LifecycleReport {
  generatedAt: string;
  decayDays: number;
  total: number;
  verified: number;
  unverified: number;
  reverified: number;
  bySource: Record<MemorySource, number>;
  totalRedactions: number;
  entries: LifecycleEntry[];
  contradictions: Contradiction[];
}

/** Read the decay window from the environment, falling back to the default. */
export function decayDaysFromEnv(env: NodeJS.ProcessEnv = process.env, fallback = DEFAULT_DECAY_DAYS): number {
  const raw = Number(env.RELAPSE_DECAY_DAYS);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : fallback;
}

interface Deploy {
  version: string;
  at: string;
}

/** The newest recorded activity per service, and which version it came from. */
function newestByService(rows: LedgerRow[]): Map<string, Deploy> {
  const newest = new Map<string, Deploy>();
  for (const row of rows) {
    const current = newest.get(row.serviceId);
    if (!current || row.at > current.at) newest.set(row.serviceId, { version: row.version, at: row.at });
  }
  return newest;
}

function classify(
  row: LedgerRow,
  effectiveAt: string,
  ageDays: number,
  decayDays: number,
  deploy: Deploy | undefined,
): { status: LifecycleStatus; reason: string } {
  if (ageDays > decayDays) {
    return {
      status: 'unverified',
      reason: `Older than the ${decayDays}-day freshness window (${Math.floor(ageDays)} days). Re-verify before it constrains a decision.`,
    };
  }
  if (deploy && deploy.version !== row.version && deploy.at > effectiveAt) {
    return {
      status: 'unverified',
      reason: `Recorded before a later deploy of ${row.serviceId} (${deploy.version}); it predates what may be the current version.`,
    };
  }
  return { status: 'verified', reason: `Fresh on ${row.version}, within the ${decayDays}-day window.` };
}

/**
 * Build the lifecycle report: a freshness verdict per row, a contradiction list,
 * and a provenance rollup. `reverified` maps ledger row id -> the time an
 * operator last re-confirmed it.
 */
export function buildLifecycle(
  rows: LedgerRow[],
  opts: { now?: number; decayDays?: number; reverified?: Map<string, string> } = {},
): LifecycleReport {
  const now = opts.now ?? Date.now();
  const decayDays = opts.decayDays ?? DEFAULT_DECAY_DAYS;
  const reverified = opts.reverified ?? new Map<string, string>();
  const deployByService = newestByService(rows);

  const entries: LifecycleEntry[] = [];
  const bySource: Record<MemorySource, number> = { agent: 0, human: 0, ingest: 0 };
  let totalRedactions = 0;
  let verified = 0;
  let unverified = 0;
  let reverifiedCount = 0;

  for (const row of rows) {
    const provenance = row.provenance;
    bySource[provenance.source] = (bySource[provenance.source] ?? 0) + 1;
    totalRedactions += provenance.redactions;

    const reverifiedAt = reverified.get(row.id);
    const effectiveAt = reverifiedAt && reverifiedAt > row.at ? reverifiedAt : row.at;
    const ageDays = Math.max(0, (now - Date.parse(effectiveAt)) / DAY_MS);
    const { status, reason } = classify(row, effectiveAt, ageDays, decayDays, deployByService.get(row.serviceId));
    if (status === 'verified') verified += 1;
    else unverified += 1;
    if (reverifiedAt) reverifiedCount += 1;

    entries.push({
      id: row.id,
      serviceId: row.serviceId,
      signatureId: row.signatureId,
      version: row.version,
      action: row.action,
      outcome: row.outcome,
      at: row.at,
      ageDays: Math.round(ageDays * 10) / 10,
      status,
      reason,
      recordedBy: provenance.recordedBy,
      source: provenance.source,
      redactions: provenance.redactions,
      ...(reverifiedAt ? { reverifiedAt } : {}),
    });
  }

  return {
    generatedAt: new Date(now).toISOString(),
    decayDays,
    total: rows.length,
    verified,
    unverified,
    reverified: reverifiedCount,
    bySource,
    totalRedactions,
    entries,
    contradictions: findContradictions(rows),
  };
}

/**
 * Find actions that both worked and failed on the same signature+version. The
 * judge resolves these by taking the latest outcome; surfacing them instead of
 * hiding them is the point — a belief that flip-flopped deserves a human look.
 */
export function findContradictions(rows: LedgerRow[]): Contradiction[] {
  const groups = new Map<string, LedgerRow[]>();
  for (const row of rows) {
    const key = [row.serviceId, row.signatureId, row.version, row.action].join('|');
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }

  const contradictions: Contradiction[] = [];
  for (const list of groups.values()) {
    const worked = list.filter((row) => row.outcome === 'worked').length;
    const failed = list.filter((row) => row.outcome === 'failed').length;
    if (worked === 0 || failed === 0) continue;
    const sorted = [...list].sort((a, b) => a.at.localeCompare(b.at));
    const first = sorted[0]!;
    const last = sorted[sorted.length - 1]!;
    contradictions.push({
      serviceId: first.serviceId,
      signatureId: first.signatureId,
      version: first.version,
      action: first.action,
      worked,
      failed,
      firstAt: first.at,
      lastAt: last.at,
      resolution: `The decision policy takes the latest outcome (${last.outcome}); the earlier ${last.outcome === 'worked' ? 'failure' : 'success'} is recalled but not trusted until a human re-verifies it.`,
    });
  }
  return contradictions.sort(
    (a, b) => a.serviceId.localeCompare(b.serviceId) || a.signatureId.localeCompare(b.signatureId) || a.action.localeCompare(b.action),
  );
}
