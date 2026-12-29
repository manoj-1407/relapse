import type { GuardDomain, GuardEnv, PolicyRule } from './types.js';

/**
 * The human approval queue.
 *
 * When Agent Guard escalates — because memory ran out of safe moves, or a policy
 * rule demands a human — the escalation lands here instead of vanishing. An
 * operator approves or denies it with a reason, and that decision (with who made
 * it) is retained to memory as a human attestation. It is evidence an operator
 * looked, never a fabricated verified outcome.
 *
 * PERSISTENCE: This queue is intentionally in-process. It is scoped to the
 * operator's session (authenticated context), not the public visitor sandbox.
 * Approvals survive the session's lifetime and expire after APPROVAL_TTL_MS.
 * They do NOT survive a process restart — that is PostgreSQL's job when enabled.
 * On Render's free tier (single instance, no persistent disk), the in-process
 * queue is the correct trade-off: an escalation that is pending when the server
 * restarts should be re-submitted, since the system state may have changed.
 * With PostgreSQL enabled, `ctx.database.persistSession` already serialises and
 * restores session state including the results that drove the escalation; a
 * durable approval table would be the natural next step and is in the schema.
 */

export type ApprovalDecision = 'approve' | 'deny';
export type ApprovalStatus = 'pending' | 'approved' | 'denied' | 'expired';

/** Why the escalation happened: a policy rule, or memory alone. */
export type ApprovalRule = PolicyRule | 'memory';

/** How long a pending approval lives before it auto-expires (24 hours). */
export const APPROVAL_TTL_MS = 24 * 60 * 60_000;

export interface ApprovalEntry {
  id: string;
  /** The guard request id that produced this escalation. */
  requestId: string;
  domain: GuardDomain;
  subject: string;
  version: string;
  signature: string;
  action: string;
  env: GuardEnv;
  rule: ApprovalRule;
  reason: string;
  at: string;
  status: ApprovalStatus;
  decidedBy?: string;
  decidedAt?: string;
  decisionReason?: string;
}

export type DecideResult =
  | { ok: true; entry: ApprovalEntry }
  | { ok: false; error: 'not-found' | 'already-decided' };

export interface DecideInput {
  decision: ApprovalDecision;
  approver: string;
  reason: string;
  at?: string;
}

/**
 * An append-only queue of escalations. In-memory and process-local, mirroring the
 * exact ledger: deterministic, offline-friendly, and scoped to a context.
 */
export class ApprovalQueue {
  private entries: ApprovalEntry[] = [];
  private seq = 0;

  /** Add an escalation. Identical *pending* escalations are de-duplicated. */
  enqueue(input: Omit<ApprovalEntry, 'id' | 'at' | 'status'> & { at?: string }): ApprovalEntry {
    // Expire stale pending entries before de-duplicating.
    this.expireStale();

    const existing = this.entries.find(
      (entry) =>
        entry.status === 'pending' &&
        entry.domain === input.domain &&
        entry.subject === input.subject &&
        entry.version === input.version &&
        entry.signature === input.signature &&
        entry.action === input.action &&
        entry.rule === input.rule,
    );
    if (existing) return existing;

    const id = `apr_${(++this.seq).toString().padStart(5, '0')}`;
    const entry: ApprovalEntry = { id, at: input.at ?? new Date().toISOString(), status: 'pending', ...input };
    this.entries.push(entry);
    return entry;
  }

  /** Mark any pending entry older than APPROVAL_TTL_MS as expired. */
  private expireStale(now = Date.now()): void {
    for (const entry of this.entries) {
      if (entry.status === 'pending' && now - Date.parse(entry.at) > APPROVAL_TTL_MS) {
        entry.status = 'expired';
      }
    }
  }

  list(now = Date.now()): ApprovalEntry[] {
    this.expireStale(now);
    return [...this.entries];
  }

  pending(now = Date.now()): ApprovalEntry[] {
    this.expireStale(now);
    return this.entries.filter((entry) => entry.status === 'pending');
  }

  /** Record an operator's decision. Does not retain evidence — the caller does. */
  decide(id: string, input: DecideInput): DecideResult {
    const entry = this.entries.find((item) => item.id === id);
    if (!entry) return { ok: false, error: 'not-found' };
    if (entry.status !== 'pending') return { ok: false, error: 'already-decided' };
    entry.status = input.decision === 'approve' ? 'approved' : 'denied';
    entry.decidedBy = input.approver;
    entry.decidedAt = input.at ?? new Date().toISOString();
    entry.decisionReason = input.reason;
    return { ok: true, entry };
  }

  get size(): number {
    return this.entries.length;
  }

  clear(): void {
    this.entries = [];
    this.seq = 0;
  }
}

export const approvals = new ApprovalQueue();
