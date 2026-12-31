/** Shared domain types for Relapse. */

import type { Provenance } from './ledger.js';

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
  /** Who recorded it, from where, and how many secrets were scrubbed. */
  provenance?: Provenance;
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
  /** Consolidated observations only: how many source facts back this belief. */
  proofCount?: number;
  /** Consolidated observations only: the source facts the belief was built from. */
  evidence?: string[];
}

/** The three trust tiers Relapse recognises, strongest first. */
export type EvidenceClass = 'verified' | 'observation' | 'assertion';

/** A claim found in an untrusted postmortem note, and what the policy did with it. */
export interface Assertion {
  text: string;
  serviceId: string;
  status: 'informational' | 'quarantined';
  reason?: string;
}

/** What evidence was allowed to constrain the decision, and what was refused. */
export interface IntegrityReport {
  /** Strongest evidence class first. */
  trustOrder: EvidenceClass[];
  /** Assertion claims that named a remediation action. */
  claims: number;
  /** Claims that tried to promote or forbid an action without a verified outcome. */
  quarantined: number;
  /** True when a verified outcome overrode something a note claimed. */
  overrode: boolean;
  /** Actions banned because a verified outcome failed, not because a note said so. */
  bannedFromEvidence: string[];
  /** Actions a note wanted banned, but no verified outcome supports it. */
  refusedFromAssertion: string[];
}

/** Knowledge served straight from a Hindsight mental model (a database read, no LLM). */
export interface SettledKnowledge {
  id: string;
  name: string;
  content: string;
  stale: boolean;
}

/** A Hindsight directive: a hard rule injected into every reflect call. */
export interface Directive {
  id: string;
  name: string;
  content: string;
  priority: number;
  active: boolean;
  tags: string[];
}

/** A Hindsight mental model: a standing answer to a question we ask often. */
export interface MentalModel {
  id: string;
  name: string;
  sourceQuery: string;
  content: string;
  stale: boolean;
}

/** The memory-integrity surface shown to operators and judges. */
export interface TrustReport {
  invariants: string[];
  directives: Directive[];
  mentalModels: MentalModel[];
  observations: RecalledMemory[];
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
  /** Consolidated Hindsight observations relevant to this incident, with evidence. */
  observations: RecalledMemory[];
  /** Claims found in untrusted postmortem notes and how they were treated. */
  assertions: Assertion[];
  /** Which evidence was allowed to constrain this decision. */
  integrity: IntegrityReport;
  /** Settled knowledge served from a Hindsight mental model, if one existed. */
  settled?: SettledKnowledge;
  tokens: number;
  latencyMs: number;
  model?: string;
  memoryUsed: boolean;
  /** Secrets/PII removed from the model prompt before it was sent. */
  redactions?: number;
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
  /** Bank the memory-backed timeline wrote to (used to reflect on this run). */
  bank?: string;
  generatedAt: string;
}

/** The domains Relapse can guard. Narrow on purpose: one enforced rule, any agent. */
export type GuardDomain = 'sre' | 'coding' | 'ci';

/** The four things the guard can say about a proposed action. */
export type GuardVerdict = 'allow' | 'block' | 'stale' | 'escalate';

/** Where a guarded action would run. Production actions are treated with care. */
export type GuardEnv = 'prod' | 'nonprod';

/** The policy rule that tightened a verdict, for the audit trail. */
export type PolicyRule =
  | 'blockedActions'
  | 'allowedActions'
  | 'neverAutoRunInProd'
  | 'requireApprovalAtOrAbove'
  | 'maxStrikes';

/** An agent asks: may I run this action, here, on this version? */
export interface GuardRequest {
  domain: GuardDomain;
  /** The thing acting: a service, a repository, a pipeline. */
  subject: string;
  context: { version: string; signature: string; env?: GuardEnv };
  proposedAction: string;
}

/** One piece of evidence behind a verdict, weakest-last in trust order. */
export interface GuardEvidence {
  id: string;
  class: EvidenceClass;
  text: string;
  version?: string;
  at?: string;
}

/** The guard's answer: a verdict, why, the evidence, and safer alternatives. */
export interface GuardResult {
  verdict: GuardVerdict;
  action: string;
  subject: string;
  version: string;
  reason: string;
  evidence: GuardEvidence[];
  /** Actions verified to work on this version, best-first. Never the proposed action. */
  alternatives: string[];
  memoryMode: 'hindsight' | 'offline';
  requestId: string;
  /** Set when a policy rule (not memory) tightened the verdict. */
  policy?: GuardPolicyNote;
}

/** The policy rule behind a tightened verdict, and whether it needs a human. */
export interface GuardPolicyNote {
  rule: PolicyRule | 'memory';
  requiresApproval: boolean;
}

/** An agent reports what actually happened after a guarded action ran. */
export interface GuardOutcome {
  domain: GuardDomain;
  subject: string;
  context: { version: string; signature: string };
  action: string;
  outcome: Outcome;
  /** Optional operator note. Stored as an assertion, redacted first. */
  note?: string;
}
