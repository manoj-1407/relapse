import type { Decision, Incident, IncidentResult } from '../src/types.js';

const INCIDENT: Incident = {
  serviceId: 'checkout-api',
  signatureId: 'db-pool-exhaustion',
  version: 'v1',
  symptom: 'p99 latency above 4s',
};

export function baseDecision(over: Partial<Decision> = {}): Decision {
  return {
    incident: INCIDENT,
    action: 'restart_pods',
    reason: '',
    source: 'memory',
    confidence: 0.9,
    banned: [],
    proven: [],
    stale: [],
    transfer: [],
    recalled: [],
    notes: [],
    observations: [],
    assertions: [],
    integrity: { trustOrder: ['verified', 'observation', 'assertion'], claims: 0, quarantined: 0, overrode: false, bannedFromEvidence: [], refusedFromAssertion: [] },
    tokens: 0,
    latencyMs: 0,
    memoryUsed: true,
    trace: [],
    ...over,
  };
}

/** Build a minimal-but-valid IncidentResult for metrics/series tests. */
export function mkResult(over: Partial<IncidentResult> & Pick<IncidentResult, 'ok' | 'mttrMin'>): IncidentResult {
  const { ok, mttrMin, ...rest } = over;
  return {
    index: 1,
    incident: INCIDENT,
    decision: baseDecision(),
    truth: [],
    verdict: ok ? 'ok' : 'bad',
    resolvedBy: 'restart_pods',
    paged: false,
    repeatedMistake: false,
    ...rest,
    ok,
    mttrMin,
  };
}
