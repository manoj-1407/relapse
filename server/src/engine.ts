import { Relapse } from './agent.js';
import { ACTION_BY_ID, BAD_FIX_PENALTY_MIN, PAGE_PENALTY_MIN, SIGNATURE_BY_ID, truthFor } from './catalog.js';
import type { Ledger } from './ledger.js';
import { Ledger as LedgerClass } from './ledger.js';
import type { MemoryBackend } from './memory.js';
import { accumulate, emptyMetrics, finalize, series } from './metrics.js';
import type { IncidentSpec, ScenarioDef } from './scenarios.js';
import { timed } from './timing.js';
import type { Decision, Incident, IncidentResult, Outcome, ScenarioRun, Verdict } from './types.js';

const mttrOf = (action: string): number => ACTION_BY_ID.get(action)?.mttrMin ?? 5;

/** Upper bound on concurrent stateless decisions inside one scenario run. */
const STATELESS_CONCURRENCY = 4;

export interface Runtime {
  agent: Relapse;
  failed: Set<string>;
  index: number;
}

export async function runIncident(
  rt: Runtime,
  spec: IncidentSpec,
  useMemory: boolean,
  dedupeToken?: string,
  precomputed?: Decision,
  /** False when the caller must not treat the simulated result as a verified outcome. */
  persistOutcome = true,
): Promise<IncidentResult> {
  const signature = SIGNATURE_BY_ID.get(spec.signatureId);
  const incident: Incident = {
    serviceId: spec.serviceId,
    signatureId: spec.signatureId,
    version: spec.version,
    symptom: signature?.symptom ?? '',
  };

  const decision = precomputed ?? (await timed(useMemory ? 'decide.with-memory' : 'decide.stateless', () => rt.agent.decide(incident, { useMemory })));
  const truth = truthFor(spec.signatureId, spec.version);

  const failKey = `${spec.serviceId}:${spec.signatureId}:${spec.version}:${decision.action}`;
  const paged = decision.action === 'escalate';
  const correct = truth.includes(decision.action);
  const repeatedMistake = !paged && rt.failed.has(failKey);

  let verdict: Verdict;
  let ok: boolean;
  let resolvedBy: string;
  if (paged) {
    verdict = 'paged';
    ok = false;
    resolvedBy = truth[0] ?? decision.action;
  } else if (correct) {
    verdict = 'ok';
    ok = true;
    resolvedBy = decision.action;
  } else {
    verdict = 'bad';
    ok = false;
    resolvedBy = truth[0] ?? decision.action;
    rt.failed.add(failKey);
  }

  const mttrMin =
    verdict === 'ok'
      ? mttrOf(decision.action)
      : verdict === 'paged'
        ? mttrOf(resolvedBy) + PAGE_PENALTY_MIN
        : mttrOf(resolvedBy) + BAD_FIX_PENALTY_MIN;

  // Persist what actually happened so the agent can learn from it. We retain the
  // action the agent *chose* (and how it turned out) — never the ground truth — so
  // the agent only ever learns what it could have observed on call.
  const memoryDown = decision.trace.some((t) => t.kind === 'guard');
  if (useMemory && !memoryDown && verdict !== 'paged' && persistOutcome) {
    const outcome: Outcome = verdict === 'ok' ? 'worked' : 'failed';
    await timed('agent.record', () => rt.agent.record(incident, decision, outcome, dedupeToken));
  }

  return {
    index: rt.index,
    incident,
    decision,
    truth,
    verdict,
    resolvedBy,
    mttrMin,
    ok,
    paged,
    repeatedMistake,
  };
}

export interface ScenarioDeps {
  memory: MemoryBackend;
  baseBank: string;
}

/** One progress tick emitted while a scenario timeline is running. */
export interface ScenarioProgress {
  phase: 'without-memory' | 'with-memory';
  /** Incidents completed in this phase so far. */
  completed: number;
  /** Incidents in this phase's timeline. */
  total: number;
  /** The incident that just finished. */
  incidentIndex: number;
  serviceId: string;
  signatureId: string;
  version: string;
  /** The useful result of the incident that just finished. */
  decision: {
    action: string;
    source: string;
    verdict: Verdict;
    ok: boolean;
    repeatedMistake: boolean;
  };
}

const progressFor = (
  phase: ScenarioProgress['phase'],
  completed: number,
  total: number,
  spec: IncidentSpec,
  result: IncidentResult,
): ScenarioProgress => ({
  phase,
  completed,
  total,
  incidentIndex: result.index,
  serviceId: spec.serviceId,
  signatureId: spec.signatureId,
  version: spec.version,
  decision: {
    action: result.decision.action,
    source: result.decision.source,
    verdict: result.verdict,
    ok: result.ok,
    repeatedMistake: result.repeatedMistake,
  },
});

async function runTimeline(
  deps: ScenarioDeps,
  scenario: ScenarioDef,
  useMemory: boolean,
  bankSuffix: string,
  onProgress?: (progress: ScenarioProgress) => void,
): Promise<ScenarioRun['off']> {
  const ledger: Ledger = new LedgerClass();
  const bank = `${deps.baseBank}-${bankSuffix}`;
  const agent = new Relapse({ bank, memory: deps.memory, ledger });
  const results: IncidentResult[] = [];
  const m = emptyMetrics();
  const rt: Runtime = { agent, failed: new Set<string>(), index: 0 };

  for (const spec of scenario.timeline) {
    rt.index += 1;
    const result = await runIncident(rt, spec, useMemory);
    results.push(result);
    accumulate(m, result);
    onProgress?.(progressFor(useMemory ? 'with-memory' : 'without-memory', results.length, scenario.timeline.length, spec, result));
  }
  return { results, metrics: finalize(m), series: series(results) };
}

/**
 * The stateless baseline never consults memory, so its decision for an incident
 * depends only on that incident. Identical (service, signature, version) rows
 * therefore share one decision, and independent rows are computed concurrently
 * (the model gate caps the provider concurrency). Folding into the timeline
 * order afterwards keeps repeat counts and metrics identical to a serial run.
 */
async function runStatelessTimeline(
  deps: ScenarioDeps,
  scenario: ScenarioDef,
  bankSuffix: string,
  onProgress?: (progress: ScenarioProgress) => void,
): Promise<ScenarioRun['off']> {
  const ledger: Ledger = new LedgerClass();
  const agent = new Relapse({ bank: `${deps.baseBank}-${bankSuffix}`, memory: deps.memory, ledger });

  const unique = new Map<string, IncidentSpec>();
  for (const spec of scenario.timeline) {
    const key = `${spec.serviceId}|${spec.signatureId}|${spec.version}`;
    if (!unique.has(key)) unique.set(key, spec);
  }
  const decisions = new Map<string, Decision>();
  const queue = [...unique.entries()];
  const workers = Array.from({ length: Math.min(STATELESS_CONCURRENCY, queue.length) }, async () => {
    for (;;) {
      const next = queue.shift();
      if (!next) return;
      const [key, spec] = next;
      const signature = SIGNATURE_BY_ID.get(spec.signatureId);
      const incident: Incident = {
        serviceId: spec.serviceId,
        signatureId: spec.signatureId,
        version: spec.version,
        symptom: signature?.symptom ?? '',
      };
      const decision = await timed('decide.stateless', () => agent.decide(incident, { useMemory: false }));
      decisions.set(key, decision);
    }
  });
  await Promise.all(workers);

  const results: IncidentResult[] = [];
  const m = emptyMetrics();
  const rt: Runtime = { agent, failed: new Set<string>(), index: 0 };
  for (const spec of scenario.timeline) {
    rt.index += 1;
    const key = `${spec.serviceId}|${spec.signatureId}|${spec.version}`;
    const result = await runIncident(rt, spec, false, undefined, decisions.get(key));
    results.push(result);
    accumulate(m, result);
    onProgress?.(progressFor('without-memory', results.length, scenario.timeline.length, spec, result));
  }
  return { results, metrics: finalize(m), series: series(results) };
}

/**
 * Run a scenario twice — once with no memory, once with Hindsight — and compare.
 * The two timelines use separate banks and do not read each other's state, so
 * they run concurrently. An optional progress callback reports each finished
 * incident (with its decision) so a caller can stream real progress.
 */
export async function runScenario(
  deps: ScenarioDeps,
  scenario: ScenarioDef,
  onProgress?: (progress: ScenarioProgress) => void,
): Promise<ScenarioRun> {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const onSuffix = `on-${stamp}`;
  const [off, on] = await Promise.all([
    runStatelessTimeline(deps, scenario, `off-${stamp}`, onProgress),
    runTimeline(deps, scenario, true, onSuffix, onProgress),
  ]);
  return {
    id: scenario.id,
    name: scenario.name,
    story: scenario.story,
    off,
    on,
    // The memory-backed bank this run wrote to. Callers (the tour) can pass it
    // to /api/lessons or /api/proof to inspect what this run actually retained.
    bank: `${deps.baseBank}-${onSuffix}`,
    generatedAt: new Date().toISOString(),
  };
}
