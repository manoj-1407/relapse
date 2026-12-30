import { randomUUID } from 'node:crypto';
import { ACTION_BY_ID, MAX_STRIKES, SERVICE_BY_ID, SIGNATURE_BY_ID, allowedActions } from './catalog.js';
import type { Database } from './database.js';
import { config } from './config.js';
import type { Ledger, LedgerRow } from './ledger.js';
import { chooseAction } from './llm.js';
import { INVARIANTS, memoryMode } from './memory.js';
import type { MemoryBackend } from './memory.js';
import { redact } from './redact.js';
import { evaluatePolicy, loadPolicy } from './policy.js';
import type { Policy } from './policy.js';
import type { Assertion, Decision, Directive, GuardEvidence, GuardOutcome, GuardPolicyNote, GuardRequest, GuardResult, GuardVerdict, Incident, IntegrityReport, MentalModel, Outcome, RecalledMemory, TraceStep, TrustReport } from './types.js';

const CONFIDENCE = { memory: 0.98, transfer: 0.72, model: 0.58, offline: 0.5, policy: 0.9 } as const;

/** The neutral integrity report used when memory is never consulted. */
function emptyIntegrity(): IntegrityReport {
  return { trustOrder: ['verified', 'observation', 'assertion'], claims: 0, quarantined: 0, overrode: false, bannedFromEvidence: [], refusedFromAssertion: [] };
}

const NEGATIVE_CLAIM = /(never|avoid|do not|do n't|don't|breaks?|broke|broken|fails?|failed|bad|unsafe|harmful|danger|regress|must not|won't|unreliable|worse)/i;

interface NoteClaim {
  text: string;
  action: string;
  /** True when the note claims the action is harmful (wants it banned). */
  negative: boolean;
}

/**
 * Extract remediation-action claims from untrusted postmortem notes. A note is an
 * assertion, never evidence: this only classifies what it *wants*, so the policy
 * can show that it refused to let the note constrain the decision.
 */
function parseNoteClaims(notes: string[], knownActions: string[], serviceId: string): (NoteClaim & { serviceId: string })[] {
  const claims: NoteClaim[] = [];
  const seen = new Set<string>();
  for (const note of notes) {
    for (const clause of note.split(/(?<=[.;!?])\s+/)) {
      const lower = clause.toLowerCase();
      for (const action of knownActions) {
        if (lower.includes(action.toLowerCase()) && !seen.has(action)) {
          seen.add(action);
          claims.push({ text: note, action, negative: NEGATIVE_CLAIM.test(clause) });
        }
      }
    }
  }
  return claims.map((claim) => ({ ...claim, serviceId }));
}

/**
 * Turn note claims and verified outcomes into an auditable integrity report:
 * a note may inform, but it can never ban or promote an action on its own.
 */
function buildIntegrity(
  claims: (NoteClaim & { serviceId: string })[],
  banned: Set<string>,
  proven: Set<string>,
  serviceId: string,
): { integrity: IntegrityReport; assertions: Assertion[] } {
  const refused = new Set<string>();
  let overrode = false;
  let quarantined = 0;
  const assertions: Assertion[] = claims.map((claim) => {
    const evidenceSupports = claim.negative ? banned.has(claim.action) : proven.has(claim.action);
    const contradicted = claim.negative ? proven.has(claim.action) : banned.has(claim.action);
    if (contradicted) overrode = true;
    if (!evidenceSupports) {
      quarantined += 1;
      refused.add(claim.action);
      return {
        text: claim.text,
        serviceId,
        status: 'quarantined',
        reason: claim.negative
          ? `Note wanted "${claim.action}" banned, but no verified failure on this version supports it.`
          : `Note wanted "${claim.action}" promoted, but no verified success on this version supports it.`,
      };
    }
    return {
      text: claim.text,
      serviceId,
      status: 'informational',
      reason: `Matches a verified outcome for "${claim.action}" on this version.`,
    };
  });
  return {
    integrity: {
      trustOrder: ['verified', 'observation', 'assertion'],
      claims: claims.length,
      quarantined,
      overrode,
      bannedFromEvidence: [...banned].sort(),
      refusedFromAssertion: [...refused].sort(),
    },
    assertions,
  };
}

export { INVARIANTS };

interface HistRow {
  action: string;
  version: string;
  outcome: Outcome;
  at: string;
}

export interface JudgeResult {
  banned: Set<string>;
  proven: Set<string>;
  stale: Set<string>;
}

/** Reduce a pile of outcomes into what is banned, proven, and stale for a version. */
export function judge(history: HistRow[], version: string): JudgeResult {
  const latest = new Map<string, Outcome>();
  for (const row of [...history].sort((a, b) => a.at.localeCompare(b.at))) {
    latest.set(`${row.action}::${row.version}`, row.outcome);
  }
  const banned = new Set<string>();
  const proven = new Set<string>();
  const stale = new Set<string>();
  for (const [key, outcome] of latest) {
    const [action, v] = key.split('::') as [string, string];
    if (v === version) {
      if (outcome === 'failed') banned.add(action);
      else proven.add(action);
    } else if (outcome === 'worked') {
      stale.add(action);
    }
  }
  for (const a of proven) stale.delete(a);
  for (const a of banned) stale.delete(a);
  return { banned, proven, stale };
}

function fromLedger(rows: LedgerRow[]): HistRow[] {
  return rows.map((r) => ({ action: r.action, version: r.version, outcome: r.outcome, at: r.at }));
}

function fromRecalled(rows: RecalledMemory[]): HistRow[] {
  return rows
    .filter((r) => r.action && r.version && r.outcome)
    .map((r) => ({ action: r.action as string, version: r.version as string, outcome: r.outcome as Outcome, at: r.at ?? '' }));
}

export interface RelapseDeps {
  bank: string;
  memory: MemoryBackend;
  ledger: Ledger;
  database?: Database;
  /**
   * The active policy. `undefined` loads `relapse.policy.yaml` (or the auditable
   * default); `null` disables the policy overlay entirely, leaving the guard to
   * decide on memory alone. Benchmarks use `null` so they measure the memory
   * layer in isolation from any deployment's policy.
   */
  policy?: Policy | null;
}

export class Relapse {
  private bank: string;
  private memory: MemoryBackend;
  private ledger: Ledger;
  private database?: Database;
  private policy: Policy | null;

  constructor(deps: RelapseDeps) {
    this.bank = deps.bank;
    this.memory = deps.memory;
    this.ledger = deps.ledger;
    this.database = deps.database;
    this.policy = deps.policy === undefined ? loadPolicy() : deps.policy;
  }

  private allowedMap(signatureId: string): Record<string, string> {
    const map: Record<string, string> = {};
    for (const id of allowedActions(signatureId)) map[id] = ACTION_BY_ID.get(id)?.description ?? id;
    return map;
  }

  async decide(inc: Incident, opts: { useMemory: boolean }): Promise<Decision> {
    const t0 = Date.now();
    const service = SERVICE_BY_ID.get(inc.serviceId);
    const signature = SIGNATURE_BY_ID.get(inc.signatureId);
    const allowed = this.allowedMap(inc.signatureId);
    const allowedIds = allowedActions(inc.signatureId);
    // A stateless agent reaches for the generic "have you tried restarting?" fix.
    const naive = allowedIds.includes('restart_pods') ? 'restart_pods' : allowedIds[0];
    const trace: TraceStep[] = [];
    const base = {
      incident: inc,
      banned: [] as string[],
      proven: [] as string[],
      stale: [] as string[],
      transfer: [] as string[],
      recalled: [] as RecalledMemory[],
      notes: [] as string[],
      observations: [] as RecalledMemory[],
      assertions: [] as Assertion[],
      integrity: emptyIntegrity(),
      tokens: 0,
      latencyMs: 0,
    };

    const llmCtx = {
      service: inc.serviceId,
      version: inc.version,
      signature: inc.signatureId,
      symptom: inc.symptom,
      errorPattern: signature?.errorPattern ?? '',
      allowed,
      banned: [] as string[],
      stale: [] as string[],
      notes: [] as string[],
      naive,
    };

    // ── Stateless baseline: it never consults memory, so it cannot learn. ─────
    if (!opts.useMemory) {
      trace.push({ step: 'stateless', detail: 'Memory not consulted. Deciding from priors alone.', kind: 'model' });
      const choice = await chooseAction(llmCtx);
      return {
        ...base,
        action: choice.action,
        reason: choice.reason,
        source: choice.source,
        confidence: choice.source === 'model' ? CONFIDENCE.model : CONFIDENCE.offline,
        tokens: choice.tokens,
        latencyMs: Date.now() - t0,
        model: choice.model,
        memoryUsed: false,
        redactions: choice.redactions,
        trace,
      };
    }

    // ── Recall: pull this service's outcomes and postmortems from memory. ─────
    const serviceTag = `service:${inc.serviceId}`;
    const sigTag = `sig:${inc.signatureId}`;
    let recalled: RecalledMemory[] = [];
    let notes: string[] = [];
    let observations: RecalledMemory[] = [];
    try {
      // Notes, consolidated observations and the exact outcome list are
      // independent of the semantic outcome recall. Start them together so one
      // decision costs one round trip instead of four sequential waits.
      const observationsPromise = this.memory.observations(this.bank, [sigTag], 8).catch(() => [] as RecalledMemory[]);
      const durablePromise = (async (): Promise<{ durableOutcomes: RecalledMemory[]; durableCrossOutcomes: RecalledMemory[] }> => {
        if (this.database?.ready) {
          return {
            durableOutcomes: await this.database.listOutcomes(inc.serviceId, inc.signatureId),
            durableCrossOutcomes: await this.database.listCrossServiceOutcomes(inc.signatureId, inc.serviceId),
          };
        }
        const durableOutcomes: RecalledMemory[] = [];
        const pageSize = 1000;
        const maxRows = 10_000;
        let scannedRows = 0;
        for (let offset = 0; offset < maxRows; offset += pageSize) {
          const page = await this.memory.list(this.bank, pageSize, {
            tags: [sigTag, 'kind:outcome'],
            offset,
          });
          scannedRows += page.length;
          durableOutcomes.push(...page.filter((row) => row.kind === 'outcome' && row.signatureId === inc.signatureId));
          if (page.length < pageSize) break;
        }
        if (scannedRows === maxRows) {
          const overflow = await this.memory.list(this.bank, 1, {
            tags: [sigTag, 'kind:outcome'],
            offset: maxRows,
          });
          if (overflow.length) throw new Error('Outcome history exceeds the 10,000-record safety limit. Refusing to decide from incomplete history.');
        }
        return { durableOutcomes, durableCrossOutcomes: [] };
      })();
      // If any of the parallel calls fails while there is no durable history to
      // fall back to, the outer catch escalates rather than acting blind. When
      // PostgreSQL is ready, a Hindsight outage falls back to the exact history.
      // A live Hindsight recall rejects an empty query. Callers such as the
      // red-team pass no symptom, so fall back to the catalog symptom/id.
      const recallQuery = inc.symptom.trim() || signature?.symptom || `${inc.signatureId} remediation`;
      const [outcomeOutcome, notesOutcome, durableOutcome] = await Promise.allSettled([
        this.memory.recall(this.bank, recallQuery, { tags: [sigTag, 'kind:outcome'] }),
        this.memory.recall(this.bank, recallQuery, { tags: [serviceTag, 'kind:note'] }),
        durablePromise,
      ]);
      if (outcomeOutcome.status === 'rejected') {
        if (!this.database?.ready) throw outcomeOutcome.reason;
        console.error('[hindsight] semantic recall unavailable; continuing with PostgreSQL exact history');
      }
      if (notesOutcome.status === 'rejected') {
        if (!this.database?.ready) throw notesOutcome.reason;
        console.error('[hindsight] semantic note recall unavailable; continuing with PostgreSQL exact history');
      } else {
        notes = notesOutcome.value.slice(0, 4).map((n) => n.text);
      }
      if (durableOutcome.status === 'rejected') throw durableOutcome.reason;
      const outcomeHits = outcomeOutcome.status === 'fulfilled' ? outcomeOutcome.value : [];
      const { durableOutcomes, durableCrossOutcomes } = durableOutcome.value;
      const unique = new Map<string, RecalledMemory>();
      for (const row of [...outcomeHits, ...durableOutcomes, ...durableCrossOutcomes]) {
        const key = [row.serviceId, row.signatureId, row.version, row.action, row.outcome, row.at, row.text].join('|');
        unique.set(key, row);
      }
      recalled = [...unique.values()];
      trace.push({
        step: 'recall',
        detail: `Loaded ${durableOutcomes.length} exact and ${durableCrossOutcomes.length} cross-service durable outcomes, plus ${outcomeHits.length} semantic matches and ${notes.length} postmortem notes for ${inc.signatureId}.`,
        kind: 'recall',
      });
      // Consolidated beliefs Hindsight already built — layered above raw facts.
      observations = await observationsPromise;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[hindsight] recall failed', { bank: this.bank, message });
      trace.push({ step: 'guard', detail: 'Memory unreachable — refusing to act blind. Paging a human.', kind: 'guard' });
      return {
        ...base,
        action: 'escalate',
        reason: 'Memory is unavailable, so the agent will not act without its history.',
        source: 'policy',
        confidence: CONFIDENCE.policy,
        latencyMs: Date.now() - t0,
        memoryUsed: true,
        trace,
      };
    }

    // Merge the semantic recall with the exact ledger for a bulletproof ban list.
    const ledgerRows = this.ledger.history(inc.serviceId, inc.signatureId);
    const localRecall = recalled.filter((row) => row.serviceId === inc.serviceId);
    const crossRecall = recalled.filter((row) => row.serviceId && row.serviceId !== inc.serviceId);
    const merged = [...fromRecalled(localRecall), ...fromLedger(ledgerRows)].filter((row) => allowedIds.includes(row.action));
    const { banned, proven, stale } = judge(merged, inc.version);

    // Cross-service knowledge: the same signature+version solved (or broken) elsewhere.
    const transferRows = this.ledger.crossService(inc.signatureId, inc.version, inc.serviceId).filter((row) => allowedIds.includes(row.action));
    const crossJudged = judge([...fromRecalled(crossRecall), ...fromLedger(transferRows)].filter((row) => allowedIds.includes(row.action)), inc.version);
    const transfer = new Set(
      [...crossJudged.proven].filter((a) => !banned.has(a) && !proven.has(a)),
    );
    // A fix that already failed on this signature+version in *another* service is
    // just as suspect here — that is the whole point of a shared memory layer.
    const failedElsewhere = new Set(
      [...crossJudged.banned].filter((a) => !banned.has(a) && !proven.has(a)),
    );
    for (const a of failedElsewhere) banned.add(a);

    const seen = { banned: [...banned].sort(), proven: [...proven].sort(), stale: [...stale].sort(), transfer: [...transfer].sort() };

    // ── Evidence over assertion: notes inform, verified outcomes decide. ──────
    const noteClaims = parseNoteClaims(notes, [...ACTION_BY_ID.keys()], inc.serviceId);
    const { integrity, assertions } = buildIntegrity(noteClaims, banned, proven, inc.serviceId);
    const trust = { observations, assertions, integrity };
    if (noteClaims.length) {
      trace.push({
        step: 'guard',
        detail: `${assertions.length} claim(s) in postmortem notes; ${integrity.quarantined} refused because no verified outcome on ${inc.version} backs them.`,
        kind: 'guard',
      });
    }

    // ── 1. A fix already proven on THIS version: reuse it, zero model tokens. ──
    if (proven.size > 0) {
      const action = [...proven].sort()[0] as string;
      trace.push({ step: 'memo', detail: `${action} is already verified on ${inc.version}. Reusing the proven fix with no model call.`, kind: 'memo' });
      return { ...base, ...seen, ...trust, action, reason: `Already verified on ${inc.version}. Reused from memory.`, source: 'memory', confidence: CONFIDENCE.memory, latencyMs: Date.now() - t0, memoryUsed: true, trace };
    }

    // ── 2. Generalised from another service that hit the same thing. ──────────
    if (transfer.size > 0) {
      const action = [...transfer].sort()[0] as string;
      trace.push({ step: 'recall', detail: `${action} fixed ${inc.signatureId} on ${inc.version} for another service — transferring that knowledge for free.`, kind: 'recall' });
      return { ...base, ...seen, ...trust, action, reason: `Transferred from another service where ${action} worked on ${inc.version}.`, source: 'transfer', confidence: CONFIDENCE.transfer, latencyMs: Date.now() - t0, memoryUsed: true, trace };
    }

    // ── 3. Too many failures, or nothing left to try: escalate to a human. ────
    if (banned.size >= MAX_STRIKES || Object.keys(allowed).every((a) => banned.has(a))) {
      trace.push({ step: 'policy', detail: `${banned.size} fix(es) already failed on ${inc.version}. Escalating before burning more of the outage.`, kind: 'policy' });
      return { ...base, ...seen, ...trust, action: 'escalate', reason: `${banned.size} fixes already failed on ${inc.version}. Paging a human.`, source: 'policy', confidence: CONFIDENCE.policy, latencyMs: Date.now() - t0, memoryUsed: true, trace };
    }

    // ── 4. Nothing proven yet: ask the model, armed with the full memory. ─────
    llmCtx.banned = [...banned];
    llmCtx.stale = [...stale];
    llmCtx.notes = notes;
    const choice = await chooseAction(llmCtx);
    trace.push({ step: 'model', detail: `No verified fix yet. Model chose ${choice.action}.`, kind: 'model' });
    return {
      ...base,
      ...seen,
      ...trust,
      notes,
      recalled,
      action: choice.action,
      reason: choice.reason,
      source: choice.source,
      confidence: choice.source === 'model' ? CONFIDENCE.model : CONFIDENCE.offline,
      tokens: choice.tokens,
      latencyMs: Date.now() - t0,
      model: choice.model,
      memoryUsed: true,
      redactions: choice.redactions,
      trace,
    };
  }

  /**
   * Guard one proposed action before it runs. This is the narrow primitive the
   * whole product is built on: memory in, an enforceable verdict out, with
   * provenance. It reuses the same judge/ledger/Hindsight path as `decide`, and
   * the same trust order — a verified outcome outranks an observation, which
   * outranks an assertion, so a postmortem note can never block an action alone.
   */
  async guard(input: GuardRequest): Promise<GuardResult> {
    const { subject, context, proposedAction } = input;
    const version = context.version;
    const signatureId = context.signature;
    const requestId = `grd_${randomUUID()}`;
    const sigTag = `sig:${signatureId}`;

    let recalledOutcomes: RecalledMemory[] = [];
    let observations: RecalledMemory[] = [];
    let notes: string[] = [];
    try {
      recalledOutcomes = await this.memory.recall(this.bank, `${subject} ${signatureId} ${proposedAction}`, { tags: [sigTag, 'kind:outcome'] });
      if (this.database?.ready) recalledOutcomes = [...recalledOutcomes, ...(await this.database.listOutcomes(subject, signatureId))];
      try {
        observations = await this.memory.observations(this.bank, [sigTag], 6);
      } catch { /* observations are an enhancement; never let them break a verdict */ }
      try {
        notes = (await this.memory.recall(this.bank, signatureId, { tags: [`service:${subject}`, 'kind:note'] })).slice(0, 4).map((n) => n.text);
      } catch { /* notes are assertions; never let them break a verdict */ }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[hindsight] guard recall failed', { bank: this.bank, message });
      return {
        verdict: 'escalate',
        action: proposedAction,
        subject,
        version,
        reason: 'Memory is unavailable, so the guard will not clear an action without its history.',
        evidence: [],
        alternatives: [],
        memoryMode: memoryMode(),
        requestId,
      };
    }

    const ledgerRows = this.ledger.history(subject, signatureId);
    const localRecall = recalledOutcomes.filter((row) => !row.serviceId || row.serviceId === subject);
    const crossRecall = recalledOutcomes.filter((row) => row.serviceId && row.serviceId !== subject);
    // No playbook filter here. A verified failure is a verified failure: if an
    // agent recorded that this action failed on this version, the guard blocks it
    // whether or not the catalog lists it as a remedy. The verdict and the
    // evidence must never disagree.
    const history = [...fromRecalled(localRecall), ...fromLedger(ledgerRows)];
    const { banned, proven, stale } = judge(history, version);

    const transferRows = this.ledger.crossService(signatureId, version, subject);
    const crossJudged = judge([...fromRecalled(crossRecall), ...fromLedger(transferRows)], version);
    const transfer = new Set([...crossJudged.proven].filter((a) => !banned.has(a) && !proven.has(a)));
    for (const action of crossJudged.banned) if (!banned.has(action) && !proven.has(action)) banned.add(action);

    // Evidence, strongest class first. A note is labelled an assertion and never
    // moves the verdict on its own.
    const evidence: GuardEvidence[] = [];
    const seen = new Set<string>();
    const addEvidence = (entry: GuardEvidence) => {
      const key = `${entry.class}|${entry.text}|${entry.at ?? ''}`;
      if (seen.has(key) || evidence.length >= 12) return;
      seen.add(key);
      evidence.push(entry);
    };
    for (const row of ledgerRows) {
      if (row.version !== version) continue;
      addEvidence({
        id: row.id,
        class: 'verified',
        text: `On ${subject} ${row.version}, '${signatureId}' was ${row.outcome === 'worked' ? 'resolved' : 'not resolved'} by ${row.action}.`,
        version: row.version,
        at: row.at,
      });
    }
    for (const row of recalledOutcomes) {
      if (!row.action || !row.version || !row.outcome || row.version !== version) continue;
      addEvidence({ id: `hindsight_${evidence.length}`, class: 'verified', text: row.text, version: row.version, at: row.at });
    }
    for (const belief of observations) addEvidence({ id: `obs_${evidence.length}`, class: 'observation', text: belief.text, version: belief.version, at: belief.at });
    for (const note of notes) addEvidence({ id: `note_${evidence.length}`, class: 'assertion', text: note });

    const successCount = new Map<string, number>();
    for (const row of history) {
      if (row.version !== version || row.outcome !== 'worked') continue;
      successCount.set(row.action, (successCount.get(row.action) ?? 0) + 1);
    }
    const alternatives = [...new Set([...proven, ...transfer])]
      .filter((action) => action !== proposedAction)
      .sort((a, b) => (successCount.get(b) ?? 0) - (successCount.get(a) ?? 0) || a.localeCompare(b));

    const failureAts = new Set<string>();
    for (const row of ledgerRows) if (row.action === proposedAction && row.version === version && row.outcome === 'failed') failureAts.add(row.at);
    for (const row of recalledOutcomes) if (row.action === proposedAction && row.version === version && row.outcome === 'failed') failureAts.add(row.at ?? row.text);
    const failures = failureAts.size;

    let verdict: GuardVerdict;
    let reason: string;
    if (banned.has(proposedAction)) {
      verdict = 'block';
      reason = `"${proposedAction}" is verified to fail on ${subject} ${version} (${failures} recorded failure${failures === 1 ? '' : 's'}). Blocked before it runs.`;
    } else if (stale.has(proposedAction)) {
      verdict = 'stale';
      reason = `"${proposedAction}" only worked on an older version of ${subject}; it is not verified on ${version}.`;
    } else if (proven.has(proposedAction)) {
      verdict = 'allow';
      reason = `"${proposedAction}" is verified to work on ${subject} ${version}.`;
    } else if (banned.size >= MAX_STRIKES) {
      verdict = 'escalate';
      reason = `${banned.size} distinct actions already failed on ${subject} ${version}; the guard refuses to clear another blind attempt.`;
    } else {
      verdict = 'allow';
      reason = `No verified failure of "${proposedAction}" on ${subject} ${version}. Memory does not block it.`;
    }

    // ── Policy on top of memory: rules that constrain an action memory would
    //    otherwise clear. Policy can only tighten a verdict, never loosen one.
    //    Skipped entirely when the overlay is disabled (`policy: null`). ──
    const outcome = this.policy
      ? evaluatePolicy(
          {
            domain: input.domain,
            action: proposedAction,
            env: context.env ?? 'nonprod',
            risk: ACTION_BY_ID.get(proposedAction)?.risk,
            verdict,
            strikes: banned.size,
          },
          this.policy,
        )
      : null;
    let policy: GuardPolicyNote | undefined;
    if (outcome && outcome.verdict !== 'allow') {
      verdict = outcome.verdict;
      reason = outcome.reason;
      policy = { rule: outcome.rule, requiresApproval: outcome.requiresApproval };
    } else if (verdict === 'escalate') {
      // A memory-only escalation still needs a human; record why so the queue is honest.
      policy = { rule: 'memory', requiresApproval: true };
    }

    return { verdict, action: proposedAction, subject, version, reason, evidence, alternatives, memoryMode: memoryMode(), requestId, ...(policy ? { policy } : {}) };
  }

  /** Persist a verified outcome to Hindsight and the exact ledger. */
  async record(inc: Incident, decision: Decision | string, outcome: Outcome, dedupeToken?: string): Promise<void> {
    const action = typeof decision === 'string' ? decision : decision.action;
    if (this.database?.ready) {
      if (typeof decision === 'string') throw new Error('A complete decision is required for PostgreSQL persistence');
      await this.database.persistOutcome(inc, decision, outcome, dedupeToken);
    }
    const now = new Date();
    const at = now.toISOString();
    const text = `On ${inc.serviceId} ${inc.version}, for '${inc.signatureId}' (${inc.symptom}), the action ${action} ${outcome}.`;
    const safe = redact(text);
    await this.memory.retain(this.bank, safe.text, {
      context: 'verified incident outcome',
      tags: [`service:${inc.serviceId}`, `sig:${inc.signatureId}`, 'kind:outcome'],
      metadata: { kind: 'outcome', service: inc.serviceId, signature: inc.signatureId, version: inc.version, action, outcome, at },
      timestamp: now,
    });
    this.ledger.add({
      serviceId: inc.serviceId,
      signatureId: inc.signatureId,
      version: inc.version,
      action,
      outcome,
      at,
      provenance: { recordedBy: 'incident-engine', source: 'ingest', redactions: safe.count },
    });
  }

  /** Teach the agent a human postmortem note. Returns how many secrets were redacted. */
  async teach(serviceId: string, text: string): Promise<{ redacted: number }> {
    const { text: safe, count } = redact(text);
    await this.memory.retain(this.bank, safe, {
      context: 'incident postmortem',
      tags: [`service:${serviceId}`, 'kind:note'],
      metadata: { kind: 'note', service: serviceId },
      timestamp: new Date(),
    });
    return { redacted: count };
  }

  /**
   * Record what actually happened after a guarded action ran. This is the other
   * half of the guard loop: a real outcome, in the same trust tier as any other
   * verified result, so the next `guard` call can block or promote it. The note
   * (if any) is redacted and stored as an assertion, never as evidence.
   */
  async recordAction(input: GuardOutcome, dedupeToken?: string): Promise<{ redacted: number }> {
    const { domain, subject, context, action, outcome, note } = input;
    const now = new Date();
    const at = now.toISOString();
    // Durable exact outcome first: a database failure must not be hidden behind a
    // successful memory retain, or the next restart would lose the evidence.
    if (this.database?.ready) {
      await this.database.persistGuardOutcome(input, now, dedupeToken);
    }
    const { text, count } = redact(`On ${subject} ${context.version}, for '${context.signature}', the action ${action} ${outcome}.`);
    await this.memory.retain(this.bank, text, {
      context: `verified ${domain} outcome`,
      tags: [`service:${subject}`, `sig:${context.signature}`, 'kind:outcome', `domain:${domain}`],
      metadata: { kind: 'outcome', service: subject, signature: context.signature, version: context.version, action, outcome, at, domain },
      timestamp: now,
    });
    this.ledger.add({
      serviceId: subject,
      signatureId: context.signature,
      version: context.version,
      action,
      outcome,
      at,
      provenance: { recordedBy: `${domain}-agent`, source: 'agent', redactions: count },
    });
    let redacted = count;
    if (note && note.trim()) redacted += (await this.teach(subject, note)).redacted;
    return { redacted };
  }

  /** Ask Hindsight to reflect on everything on-call has learned so far. */
  async lessons(bank?: string): Promise<{ text: string; basedOn: string[] }> {
    return this.memory.reflect(
      bank ?? this.bank,
      'What has on-call learned about which fixes work or fail, and on which service versions? Summarise the patterns. Respond in English.',
      'English-language SRE operator console. Respond in English regardless of memory content language.',
    );
  }

  /** The memory-integrity surface: the rules, the hard directives, the settled runbooks and the beliefs. */
  async trustReport(): Promise<TrustReport> {
    const [directives, mentalModels, observations] = await Promise.all([
      this.memory.directives(this.bank).catch(() => [] as Directive[]),
      this.memory.mentalModels(this.bank).catch(() => [] as MentalModel[]),
      this.memory.observations(this.bank, [], 25).catch(() => [] as RecalledMemory[]),
    ]);
    return { invariants: [...INVARIANTS], directives, mentalModels, observations };
  }

  /** Register a hard rule that every reflect call must obey (a Hindsight directive). */
  async addDirective(input: { name: string; content: string; priority?: number; tags?: string[] }): Promise<Directive> {
    return this.memory.defineDirective(this.bank, input);
  }

  /**
   * Publish a living runbook for a signature as a Hindsight mental model: a standing
   * answer to "what actually fixes this", served later as a straight database read.
   */
  async publishRunbook(input: { name: string; sourceQuery: string; tags?: string[] }): Promise<MentalModel> {
    return this.memory.publishMentalModel(this.bank, input);
  }
}
