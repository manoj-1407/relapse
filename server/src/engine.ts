import { Relapse } from './agent.js';
import { ACTION_BY_ID, BAD_FIX_PENALTY_MIN, PAGE_PENALTY_MIN, SIGNATURE_BY_ID, truthFor } from './catalog.js';
import type { Ledger } from './ledger.js';
import { Ledger as LedgerClass } from './ledger.js';
import type { MemoryBackend } from './memory.js';
import { accumulate, emptyMetrics, finalize, series } from './metrics.js';
import type { IncidentSpec, ScenarioDef } from './scenarios.js';
import type { Incident, IncidentResult, Outcome, ScenarioRun, Verdict } from './types.js';

const mttrOf = (action: string): number => ACTION_BY_ID.get(action)?.mttrMin ?? 5;

export interface Runtime {
  agent: Relapse;
  failed: Set<string>;
  index: number;
}

export async function runIncident(rt: Runtime, spec: IncidentSpec, useMemory: boolean, dedupeToken?: string): Promise<IncidentResult> {
  const signature = SIGNATURE_BY_ID.get(spec.signatureId);
  const incident: Incident = {
    serviceId: spec.serviceId,
    signatureId: spec.signatureId,
    version: spec.version,
    symptom: signature?.symptom ?? '',
  };

  const decision = await rt.agent.decide(incident, { useMemory });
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
  if (useMemory && !memoryDown && verdict !== 'paged') {
    const outcome: Outcome = verdict === 'ok' ? 'worked' : 'failed';
    await rt.agent.record(incident, decision, outcome, dedupeToken);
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
}

async function runTimeline(
  deps: ScenarioDeps,
  scenario: ScenarioDef,
  useMemory: boolean,
  bankSuffix: string,
  onProgress?: (progress: ScenarioProgress) => void,
): Promise<ScenarioRun['off']> {
  const ledger: Ledger = new LedgerClass();
  const bank = useMemory ? `${deps.baseBank}-${bankSuffix}` : `${deps.baseBank}-unused`;
  const agent = new Relapse({ bank, memory: deps.memory, ledger });
  const results: IncidentResult[] = [];
  const m = emptyMetrics();
  const rt: Runtime = { agent, failed: new Set<string>(), index: 0 };

  for (const spec of scenario.timeline) {
    rt.index += 1;
    const result = await runIncident(rt, spec, useMemory);
    results.push(result);
    accumulate(m, result);
    onProgress?.({
      phase: useMemory ? 'with-memory' : 'without-memory',
      completed: results.length,
      total: scenario.timeline.length,
      incidentIndex: rt.index,
      serviceId: spec.serviceId,
      signatureId: spec.signatureId,
      version: spec.version,
    });
  }
  return { results, metrics: finalize(m), series: series(results) };
}

/**
 * Run a scenario twice — once with no memory, once with Hindsight — and compare.
 * The two timelines use separate banks and do not read each other's state, so
 * they run concurrently. An optional progress callback reports each finished
 * incident so a caller can stream real progress instead of timing out.
 */
export async function runScenario(
  deps: ScenarioDeps,
  scenario: ScenarioDef,
  onProgress?: (progress: ScenarioProgress) => void,
): Promise<ScenarioRun> {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const [off, on] = await Promise.all([
    runTimeline(deps, scenario, false, `off-${stamp}`, onProgress),
    runTimeline(deps, scenario, true, `on-${stamp}`, onProgress),
  ]);
  return {
    id: scenario.id,
    name: scenario.name,
    story: scenario.story,
    off,
    on,
    generatedAt: new Date().toISOString(),
  };
}
