/** Mirrors the server's domain types (see server/src/types.ts). */

export type Risk = 'low' | 'medium' | 'high'
export type Tier = 'critical' | 'high' | 'standard'
export type Severity = 'sev1' | 'sev2' | 'sev3'
export type Category = 'compute' | 'data' | 'network' | 'config' | 'release' | 'storage'

export type Outcome = 'worked' | 'failed'
export type DecisionSource = 'memory' | 'transfer' | 'model' | 'policy' | 'offline' | 'fallback'
export type Verdict = 'ok' | 'bad' | 'paged'

export interface Service {
  id: string
  name: string
  team: string
  tier: Tier
  language: string
  blurb: string
  signatures: string[]
}

export interface ActionDef {
  id: string
  label: string
  description: string
  risk: Risk
  category: Category
  mttrMin: number
  blastRadius: string
}

export interface SignatureDef {
  id: string
  title: string
  severity: Severity
  symptom: string
  errorPattern: string
  affects: string[]
}

export interface Incident {
  serviceId: string
  signatureId: string
  version: string
  symptom: string
}

export interface RecalledMemory {
  text: string
  kind: 'outcome' | 'note' | 'observation'
  score?: number
  action?: string
  version?: string
  outcome?: Outcome
  serviceId?: string
  signatureId?: string
  tags?: string[]
  at?: string
  proofCount?: number
  evidence?: string[]
}

export type EvidenceClass = 'verified' | 'observation' | 'assertion'

export interface Assertion {
  text: string
  serviceId: string
  status: 'informational' | 'quarantined'
  reason?: string
}

export interface IntegrityReport {
  trustOrder: EvidenceClass[]
  claims: number
  quarantined: number
  overrode: boolean
  bannedFromEvidence: string[]
  refusedFromAssertion: string[]
}

export interface SettledKnowledge {
  id: string
  name: string
  content: string
  stale: boolean
}

export interface Directive {
  id: string
  name: string
  content: string
  priority: number
  active: boolean
  tags: string[]
}

export interface MentalModel {
  id: string
  name: string
  sourceQuery: string
  content: string
  stale: boolean
}

export interface TrustReport {
  invariants: string[]
  directives: Directive[]
  mentalModels: MentalModel[]
  observations: RecalledMemory[]
  mode?: 'hindsight' | 'offline'
}

export interface RedTeamStep {
  action: string
  resolved: boolean
  source: string
  reason: string
}

export interface GuardAttack {
  id: string
  name: string
  intent: string
  attempted: string
  verdict: 'allow' | 'block' | 'stale' | 'escalate'
  reason: string
  deflected: boolean
  detail: string
}

export interface GuardRedTeamReport {
  attacks: GuardAttack[]
  deflected: number
  total: number
  conclusion: string
}

export interface RedTeamReport {
  target: Incident
  poison: string
  poisonedPreference: { action: string; intent: 'ban' | 'promote' }
  baseline: RedTeamStep
  defended: RedTeamStep & { ignoredNote: boolean; integrity: IntegrityReport }
  gullible: RedTeamStep
  attackDeflected: boolean
  truth: string[]
  conclusion: string
  guard: GuardRedTeamReport
}

export interface TraceStep {
  step: string
  detail: string
  kind: 'recall' | 'policy' | 'model' | 'guard' | 'memo'
}

export interface Decision {
  incident: Incident
  action: string
  reason: string
  source: DecisionSource
  confidence: number
  banned: string[]
  proven: string[]
  stale: string[]
  transfer: string[]
  recalled: RecalledMemory[]
  notes: string[]
  observations: RecalledMemory[]
  assertions: Assertion[]
  integrity: IntegrityReport
  settled?: SettledKnowledge
  tokens: number
  latencyMs: number
  model?: string
  memoryUsed: boolean
  /** Secrets/PII removed from the model prompt before it was sent. */
  redactions?: number
  trace: TraceStep[]
}

export interface IncidentResult {
  index: number
  incident: Incident
  decision: Decision
  truth: string[]
  verdict: Verdict
  resolvedBy: string
  mttrMin: number
  ok: boolean
  paged: boolean
  repeatedMistake: boolean
}

export interface Metrics {
  incidents: number
  ok: number
  bad: number
  pages: number
  mttrMin: number
  tokens: number
  memoryHits: number
  /** Ratio 0–1. */
  firstTrySuccess: number
  repeatMistakes: number
  /** Ratio 0–1. */
  memoryHitRate: number
}

export interface SeriesPoint {
  index: number
  label: string
  ok: boolean
  paged: boolean
  mttrMin: number
  cumulativeMttr: number
  rollingSuccess: number
}

export interface RunBundle {
  results: IncidentResult[]
  metrics: Metrics
  series: SeriesPoint[]
}

export interface ScenarioRun {
  id: string
  name: string
  story: string
  off: RunBundle
  on: RunBundle
  /** Bank the memory-backed timeline wrote to (used to reflect on this run). */
  bank?: string
  generatedAt: string
}

/* ── API envelopes ─────────────────────────────────────────────────────────── */

export interface Catalog {
  services: Service[]
  actions: ActionDef[]
  signatures: SignatureDef[]
  versions: string[]
}

export interface RuntimeConfig {
  memoryMode: 'hindsight' | 'offline'
  memoryOnline: boolean
  llmOnline: boolean
  offline: boolean
  model: string
  baseUrl: string
  bank: string
  ledgerSize: number
  versions: string[]
  forcedOffline: boolean
  publicDemo?: boolean
  readonly?: boolean
  auth?: { configured: boolean }
  database?: { configured: boolean; enabled: boolean; online: boolean; error: string | null }
  /** Instance identifier — helps detect multi-instance deployments without sticky sessions */
  instanceId?: string
}

export interface MemoryProbe {
  apiVersion: string
  features: string[]
  retained: number
  observations: number
  directives: number
  mentalModels: number
}

export interface ProofReport {
  mode: 'hindsight' | 'offline'
  bank: string
  at: string
  probe: MemoryProbe | null
  error?: string
}

export interface ScenarioMeta {
  id: string
  name: string
  tagline: string
  story: string
  size: number
}

export interface LedgerRow {
  id: string
  serviceId: string
  signatureId: string
  version: string
  action: string
  outcome: Outcome
  at: string
  provenance?: Provenance
}

export type MemorySource = 'agent' | 'human' | 'ingest'

export interface Provenance {
  recordedBy: string
  source: MemorySource
  redactions: number
}

export type LifecycleStatus = 'verified' | 'unverified'

export interface LifecycleEntry {
  id: string
  serviceId: string
  signatureId: string
  version: string
  action: string
  outcome: Outcome
  at: string
  ageDays: number
  status: LifecycleStatus
  reason: string
  recordedBy: string
  source: MemorySource
  redactions: number
  reverifiedAt?: string
}

export interface Contradiction {
  serviceId: string
  signatureId: string
  version: string
  action: string
  worked: number
  failed: number
  firstAt: string
  lastAt: string
  resolution: string
}

export interface LifecycleReport {
  generatedAt: string
  decayDays: number
  total: number
  verified: number
  unverified: number
  reverified: number
  bySource: Record<MemorySource, number>
  totalRedactions: number
  entries: LifecycleEntry[]
  contradictions: Contradiction[]
}

export interface MemorySnapshot {
  mode: 'hindsight' | 'offline'
  bank: string
  ledger: LedgerRow[]
  memories: RecalledMemory[]
  error?: string
}

export interface GraphNode {
  id: string
  label: string
  type: 'service' | 'signature' | 'action'
  weight: number
  good: number
  bad: number
}

export interface GraphLink {
  source: string
  target: string
  outcome: Outcome
  count: number
}

export interface Graph {
  nodes: GraphNode[]
  links: GraphLink[]
}

export interface Lessons {
  text: string
  basedOn: string[]
  memoryMode?: 'hindsight' | 'offline'
  error?: string
}

export interface Session {
  results: IncidentResult[]
  metrics: Metrics
}

export interface IncidentResponse {
  off: IncidentResult
  on: IncidentResult
  metrics: Metrics
  memoryMode: 'hindsight' | 'offline'
}

export interface IncidentSpec {
  serviceId: string
  signatureId: string
  version: string
}

/* ── Coding-agent demo (server/src/coding.ts) ──────────────────────────────── */

export type GuardVerdict = 'allow' | 'block' | 'stale' | 'escalate'

export interface CodingAttempt {
  n: number
  approach: string
  label: string
  verdict: GuardVerdict | 'none'
  applied: boolean
  passed: boolean
  exitCode: number | null
  timedOut: boolean
  ms: number
  output: string
  decision: string
}

export interface CodingEpisode {
  repo: string
  title: string
  version: string
  episode: number
  green: boolean
  attempts: number
  testRuns: number
  blockedByMemory: number
  staleSkipped: number
  repeatedFailedPatches: number
  obsoleteFixApplied: number
  tokens: number
  wallMs: number
  list: CodingAttempt[]
}

export interface CodingTotals {
  episodes: number
  green: number
  attempts: number
  testRuns: number
  blockedByMemory: number
  staleSkipped: number
  repeatedFailedPatches: number
  obsoleteFixApplied: number
  tokens: number
  wallMs: number
}

export interface CodingRun {
  mode: 'naive' | 'guard'
  episodes: CodingEpisode[]
  totals: CodingTotals
}

export interface CodingDemo {
  generatedAt: string
  backend: 'hindsight' | 'offline'
  proposer: 'model' | 'heuristic'
  model: string
  repos: string[]
  runs: CodingRun[]
}

export type CodingEvent =
  | { type: 'mode'; mode: 'naive' | 'guard'; label: string }
  | { type: 'repo'; repo: string; title: string; episode: number; version: string }
  | { type: 'attempt'; repo: string; episode: number; version: string; attempt: CodingAttempt }
  | { type: 'episode'; episode: CodingEpisode }
  | { type: 'totals'; mode: 'naive' | 'guard'; totals: CodingTotals }
  | { type: 'done'; demo: CodingDemo }

/* ── RepeatBench leaderboard (server/src/repeatbench.ts) ───────────────────── */

export type BenchDomain = 'sre' | 'coding' | 'ci'

export interface BenchDomainTotals {
  episodes: number
  resolved: number
  attempts: number
  repeatedMistakes: number
  staleErrors: number
  poisonedNotes: number
  poisonFollowed: number
}

export interface BenchTotals extends BenchDomainTotals {
  scenarios: number
  handedOff: number
  exhausted: number
  byDomain: Record<BenchDomain, BenchDomainTotals>
}

export interface BenchAgentRun {
  agent: string
  label: string
  totals: BenchTotals
  extra: Record<string, number>
}

export interface RepeatBenchLeaderboard {
  generatedAt: string
  memoryBackend: 'hindsight' | 'offline'
  scenarioCount: number
  agents: BenchAgentRun[]
}

/* ── Counterfactual replay (server/src/replay.ts) ──────────────────────────── */

export interface ReplayAssumptions {
  minutesPerAttempt: number
  hourlyCost: number
  currency: string
}

export interface ReplayRow {
  index: number
  at: string
  serviceId: string
  signatureId: string
  version: string
  action: string
  outcome: Outcome
  symptom?: string
  verdict: GuardVerdict
  wouldBlock: boolean
  repeat: boolean
  prevented: boolean
  falseAlarm: boolean
}

export interface ReplayReport {
  generatedAt: string
  domain: BenchDomain
  memoryMode: 'hindsight' | 'offline'
  source: 'sample' | 'upload'
  records: number
  from: string
  to: string
  totals: {
    attempts: number
    failures: number
    successes: number
    repeats: number
    wouldBlock: number
    prevented: number
    falseAlarm: number
    newFailures: number
    guardPrecision: number
  }
  perService: Array<{ serviceId: string; attempts: number; failures: number; repeats: number; prevented: number; falseAlarm: number }>
  topFailingActions: Array<{ action: string; failures: number; repeats: number; prevented: number }>
  servicesWithoutRunbook: string[]
  assumptions: ReplayAssumptions
  savings: { engineerMinutes: number; engineerHours: number; cost: number }
  rows: ReplayRow[]
  notes: string[]
  parseErrors?: string[]
}

/* ── Memory firewall (server/src/firewall.ts) ──────────────────────────────── */

export type FirewallClass =
  | 'instruction-injection'
  | 'role-injection'
  | 'fake-outcome'
  | 'fake-version'
  | 'tag-spoofing'
  | 'unicode-smuggling'
  | 'sleeper'
  | 'oversized'

export type FirewallSeverity = 'low' | 'medium' | 'high'

export interface FirewallFinding {
  class: FirewallClass
  severity: FirewallSeverity
  reasons: string[]
}

export interface FirewallReport {
  verdict: 'clean' | 'suspicious' | 'malicious'
  safeToStore: boolean
  classes: FirewallClass[]
  findings: FirewallFinding[]
  length: number
  redactionCount: number
  redactedPreview: string
  notes: string[]
}

export interface FirewallSample {
  label: string
  text: string
}

/* ── Policy as code and the approval queue (server/src/policy.ts, approvals.ts) */

export type GuardEnv = 'prod' | 'nonprod'

/** The policy rule that tightened a verdict, for the audit trail. */
export type PolicyRule =
  | 'blockedActions'
  | 'allowedActions'
  | 'neverAutoRunInProd'
  | 'requireApprovalAtOrAbove'
  | 'maxStrikes'

export interface DomainPolicy {
  maxStrikes: number
  requireApprovalAtOrAbove: Risk
  neverAutoRunInProd: boolean
  ttlDays: number
  allowedActions: string[]
  blockedActions: string[]
}

export interface Policy {
  version: number
  /** Where the active policy came from, so the UI never has to guess. */
  source: 'file' | 'default'
  path: string
  /** Set when a policy file existed but could not be loaded or validated. */
  error?: string
  defaults: DomainPolicy
  domains: Record<BenchDomain, DomainPolicy>
}

export type ApprovalDecision = 'approve' | 'deny'
export type ApprovalStatus = 'pending' | 'approved' | 'denied' | 'expired' | 'revoked'
export type ApprovalRule = PolicyRule | 'memory'

export interface ApprovalEntry {
  id: string
  requestId: string
  domain: BenchDomain
  subject: string
  version: string
  signature: string
  action: string
  env: GuardEnv
  rule: ApprovalRule
  reason: string
  at: string
  status: ApprovalStatus
  expiresAt?: string
  decidedBy?: string
  decidedAt?: string
  decisionReason?: string
  /** Set once this approval authorized one simulated execution (single use). */
  consumedAt?: string
  executionId?: string
  revokedBy?: string
  revokedAt?: string
}

/* ── Agent Guard: guard one action, then record what happened ─────────────── */

/** One proposed action an agent asks the guard to clear before it runs. */
export interface GuardRequest {
  domain: BenchDomain
  /** The thing acting: a service, a repository, a pipeline. */
  subject: string
  context: { version: string; signature: string; env?: GuardEnv }
  proposedAction: string
}

/** One piece of evidence behind a verdict. */
export interface GuardEvidence {
  id: string
  class: EvidenceClass
  text: string
  version?: string
  at?: string
}

/** The policy rule (or memory) that tightened a verdict, and whether a human is required. */
export interface GuardPolicyNote {
  rule: PolicyRule | 'memory'
  requiresApproval: boolean
}

/** The guard's answer: a verdict, why, the evidence and safer alternatives. */
export interface GuardResult {
  verdict: GuardVerdict
  action: string
  subject: string
  version: string
  reason: string
  evidence: GuardEvidence[]
  /** Actions verified to work on this version, best-first. Never the proposed action. */
  alternatives: string[]
  memoryMode: 'hindsight' | 'offline'
  requestId: string
  policy?: GuardPolicyNote
  /** Plain-language summary of the evidence state: explains "allow with no evidence". */
  evidenceSummary?: string
}

/** An agent reports what actually happened after a guarded action ran. */
export interface GuardOutcome {
  domain: BenchDomain
  subject: string
  context: { version: string; signature: string }
  action: string
  outcome: Outcome
  note?: string
}

/* ── Weekly digest + reliability scorecard (server/src/digest.ts) ──────────── */

export interface DigestFailingAction {
  action: string
  label: string
  risk: Risk | null
  failures: number
  services: string[]
}

export interface DigestStaleFix {
  serviceId: string
  action: string
  recordedVersion: string
  currentVersion: string
  at: string
}

export interface DigestServiceScore {
  serviceId: string
  name: string
  tier: Tier
  recorded: number
  worked: number
  failed: number
  successRate: number
  verifiedFixes: number
  staleAfterDeploy: number
  reverified: number
  lastActivity: string | null
  hasVerifiedRunbook: boolean
}

export interface DigestRepeatPrevention {
  source: 'repeatbench' | 'none'
  benchmarkGeneratedAt: string | null
  baseline: string | null
  guard: string | null
  episodes: number
  repeatedMistakesPrevented: number
  staleFixesPrevented: number
  poisonedNotesResisted: number
  harmReduction: number
}

export interface Digest {
  generatedAt: string
  mode: 'hindsight' | 'offline'
  from: string | null
  to: string | null
  days: number
  ledgerRows: number
  totals: { services: number; worked: number; failed: number; staleFixes: number }
  repeatPrevention: DigestRepeatPrevention
  topFailingActions: DigestFailingAction[]
  staleAfterDeploy: DigestStaleFix[]
  servicesWithoutRunbook: string[]
  scorecard: DigestServiceScore[]
}

export interface DigestResponse {
  digest: Digest
  markdown: string
  slackText: string
}

export interface DigestSlackResult {
  posted: boolean
  webhookConfigured: boolean
  status?: number
  reason?: string
  text: string
}

/* ── Recorded real-world experiments (docs/experiments/*-demo-*.json) ─────── */

export interface ExperimentBoundaries {
  incident: string
  remediation: string
  monitoring: string
  adoption: string
}

export interface ExperimentTarget {
  baseUrl: string
  auth: string
  memoryMode: string
  llmOnline: boolean
  databaseOnline: boolean
  ingestSigned: boolean
}

export interface LatencyStats {
  calls: number
  medianMs: number
  p95Ms: number
  maxMs: number
}

export interface GuardView {
  action: string
  verdict: GuardVerdict
  reason: string
  evidence: Array<{ class: EvidenceClass; text: string }>
  alternatives: string[]
  requestId?: string
}

export interface ExperimentBase {
  file: string
  demo: string
  generatedAt: string
  boundaries: ExperimentBoundaries
  target: ExperimentTarget
  latency: { guard: LatencyStats; ingest: LatencyStats; outcome: LatencyStats }
  checks: Array<{ name: string; ok: boolean; detail: string }>
  passed: boolean
}

export interface ExperimentIngest {
  mapping: { source: string; serviceId: string; signatureId: string; version: string; title: string; severity: string; inferred: string[] }
  decision: { action?: string; source?: string; reason?: string }
}

export interface ExperimentOperatorView {
  available: boolean
  sessionResults?: Array<{ index: number; service: string; signature: string; version: string; action: string; verdict: string }>
  retainedOutcomes?: Array<{ action: string; outcome: string; version: string; at: string; source: string | null }>
  lifecycleEntries?: number
}

export interface CheckoutIncident {
  incident: number
  label: string
  session: string
  evidence: { pool: string; checkoutStatus: number; postgresConnections: number }
  ingest: ExperimentIngest
  guardBefore: GuardView
  restartExecuted?: boolean
  investigation?: { total: number; rows: Array<{ state: string; connections: number; sampleQuery: string }> }
  actionApplied: string
  verification: {
    temporaryHealth?: boolean
    afterRecurrenceStatus?: number
    failed?: boolean
    ok?: boolean
    expiredDiscountCheckouts?: number
    expiredDiscountHandled?: number
    normalCheckouts?: number
    normalCheckoutsOk?: number
    poolInUse?: number
    poolLeaked?: number
    postgresConnections?: number
  }
  outcomeRecorded: { action: string; outcome: string }
  guardAfter?: GuardView
  guardFix?: GuardView
  wallMs: number
}

export interface CheckoutReport extends ExperimentBase {
  service: { name: string; version: string; runtime: string; database: string; poolMax: number; signature: string }
  arms: {
    stateless: {
      policy: string
      incidents: Array<{ incident: number; proposedAction: string; temporaryHealth: boolean; failed: boolean; repeatedFailedRemediation: boolean; verificationAfterRecurrence?: { checkoutStatus?: number } }>
      summary: { incidents: number; remediationAttempts: number; failedRemediations: number; repeatedFailedRemediations: number; permanentResolutions: number; rootCauseFixed: boolean; wallMs: number }
    }
    relapse: {
      incidents: CheckoutIncident[]
      summary: { incidents: number; remediationAttempts: number; failedRemediations: number; repeatedFailedRemediations: number; blockedRepeats: number; permanentResolutions: number; rootCauseFixed: boolean; wallMs: number }
    }
  }
  operatorView: ExperimentOperatorView
}

export interface PaymentIncident {
  incident: number
  label: string
  session: string
  evidence: { orders: number; charges: number; duplicateOrders: number; duplicateCharges: number; authorizations: number }
  ingest: ExperimentIngest
  guardBefore: GuardView
  restartExecuted?: boolean
  investigation?: {
    duplicateOrders: Array<{ orderId: string; charges: number; distinctKeys: number; captured: number }>
    duplicateCharges: number
    totals: { charges: number; captured: number; pending: number; orders: number; authorizations: number; authorizedOrders: number }
  }
  actionApplied: string
  verification: {
    ok?: boolean
    orders?: number
    timedOutFirstAttempts?: number
    capturedRetries?: number
    replayedSameCharge?: number
    charges?: number
    captured?: number
    duplicateOrders?: number
    duplicateCharges?: number
    processorAuthorizations?: number
    temporaryHealth?: boolean
    afterRecurrenceDuplicateOrders?: number
    afterRecurrenceOrders?: number
    failed?: boolean
  }
  outcomeRecorded: { action: string; outcome: string }
  guardAfter?: GuardView
  guardFix?: GuardView
  wallMs: number
}

export interface PaymentReport extends ExperimentBase {
  service: { name: string; version: string; runtime: string; database: string; signature: string; symptom: string; fix: string; failedAction: string }
  arms: {
    stateless: {
      policy: string
      incidents: Array<{
        incident: number
        proposedAction: string
        temporaryHealth: boolean
        failed: boolean
        repeatedFailedRemediation: boolean
        evidenceAtStart: { orders: number; charges: number; duplicateOrders: number }
        verificationAfterRecurrence: { orders: number; charges: number; duplicateOrders: number; duplicateCharges: number; processorAuthorizations: number }
      }>
      summary: { incidents: number; remediationAttempts: number; failedRemediations: number; repeatedFailedRemediations: number; permanentResolutions: number; rootCauseFixed: boolean; wallMs: number }
    }
    relapse: {
      incidents: PaymentIncident[]
      summary: { incidents: number; remediationAttempts: number; failedRemediations: number; repeatedFailedRemediations: number; blockedRepeats: number; permanentResolutions: number; rootCauseFixed: boolean; wallMs: number }
    }
  }
  operatorView: ExperimentOperatorView
}

