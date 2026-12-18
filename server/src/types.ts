/** Shared domain types for Relapse. */

export type Risk = 'low' | 'medium' | 'high';
export type Tier = 'critical' | 'high' | 'standard';
export type Severity = 'sev1' | 'sev2' | 'sev3';
export type Category = 'compute' | 'data' | 'network' | 'config' | 'release' | 'storage';

export type Outcome = 'worked' | 'failed';
export type DecisionSource = 'memory' | 'transfer' | 'model' | 'policy' | 'offline' | 'fallback';
export type Verdict = 'ok' | 'bad' | 'paged';

export interface Service {
  id: string;
  name: string;
  team: string;
  tier: Tier;
  language: string;
  blurb: string;
  /** Failure signatures this service is known to hit. */
  signatures: string[];
}

export interface ActionDef {
  id: string;
  label: string;
  description: string;
  risk: Risk;
  category: Category;
  mttrMin: number;
  blastRadius: string;
}

export interface SignatureDef {
  id: string;
  title: string;
  severity: Severity;
  /** The customer-facing symptom text. */
  symptom: string;
  /** The scary log line an SRE would grep for. */
  errorPattern: string;
  /** Actions that could plausibly help on *some* version (includes decoys). */
  affects: string[];
}

export interface Incident {
  serviceId: string;
  signatureId: string;
  version: string;
  symptom: string;
}

/** A single verified outcome, retained to Hindsight and mirrored in the ledger. */
export interface OutcomeMemory {
  id: string;
  serviceId: string;
  signatureId: string;
  version: string;
  action: string;
  outcome: Outcome;
  at: string;
  tier: 'experience';
}

export interface RecalledMemory {
  text: string;
  kind: 'outcome' | 'note' | 'observation';
  score?: number;
  action?: string;
  version?: string;
  outcome?: Outcome;
  serviceId?: string;
  signatureId?: string;
  tags?: string[];
  at?: string;
}

export interface Decision {
  incident: Incident;
  action: string;
  reason: string;
  source: DecisionSource;
  confidence: number;
  /** Actions proven to fail on this exact version. */
  banned: string[];
  /** Actions proven to work on this exact version. */
  proven: string[];
  /** Actions that worked on an older version (suspicious here). */
  stale: string[];
  /** Cross-service fixes that worked on this signature+version elsewhere. */
  transfer: string[];
  /** Raw recalled memory text used to build the context. */
  recalled: RecalledMemory[];
  notes: string[];
  tokens: number;
  latencyMs: number;
  model?: string;
  memoryUsed: boolean;
  /** Human-readable trace of the reasoning steps. */
  trace: TraceStep[];
}

export interface TraceStep {
  step: string;
  detail: string;
  kind: 'recall' | 'policy' | 'model' | 'guard' | 'memo';
}

export interface IncidentResult {
  index: number;
  incident: Incident;
  decision: Decision;
  /** Which action actually fixes this incident in the simulated world. */
  truth: string[];
  verdict: Verdict;
  resolvedBy: string;
  mttrMin: number;
  ok: boolean;
  paged: boolean;
  /** True if the chosen action had already failed on this version earlier in the run. */
  repeatedMistake: boolean;
}

export interface Metrics {
  incidents: number;
  ok: number;
  bad: number;
  pages: number;
  mttrMin: number;
  tokens: number;
  memoryHits: number;
  firstTrySuccess: number;
  repeatMistakes: number;
  memoryHitRate: number;
}

export interface SeriesPoint {
  index: number;
  label: string;
  ok: boolean;
  paged: boolean;
  mttrMin: number;
  cumulativeMttr: number;
  rollingSuccess: number;
}

export interface ScenarioRun {
  id: string;
  name: string;
  story: string;
  off: { results: IncidentResult[]; metrics: Metrics; series: SeriesPoint[] };
  on: { results: IncidentResult[]; metrics: Metrics; series: SeriesPoint[] };
  generatedAt: string;
}
