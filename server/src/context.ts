import { Relapse } from './agent.js';
import { ApprovalQueue } from './approvals.js';
import { config } from './config.js';
import { Ledger } from './ledger.js';
import type { MemoryBackend } from './memory.js';
import { getMemory } from './memory.js';
import { loadPolicy } from './policy.js';
import type { Policy } from './policy.js';
import { Session } from './session.js';
import { Database } from './database.js';

/** Mutable application context: memory backend, exact ledger, session, and the agent. */
export class Context {
  readonly memory: MemoryBackend;
  readonly ledger = new Ledger();
  readonly session = new Session();
  /** Pending escalations waiting for a human, and the decisions already made. */
  readonly approvals = new ApprovalQueue();
  /** The active policy-as-code, loaded once per context. */
  readonly policy: Policy;
  readonly database: Database | null;
  private readonly sandboxBase: string | null;
  private generation = 0;
  bank: string;
  agent: Relapse;

  constructor(opts: { sandbox?: { memory: MemoryBackend; visitor: string } } = {}) {
    this.memory = opts.sandbox?.memory ?? getMemory();
    this.database = opts.sandbox ? null : config.database.url ? new Database(config.database.url) : null;
    this.sandboxBase = opts.sandbox ? `${config.bankId}-sbx-${opts.sandbox.visitor}` : null;
    this.policy = loadPolicy();
    this.bank = this.nextBank();
    this.agent = new Relapse({ bank: this.bank, memory: this.memory, ledger: this.ledger, database: this.database ?? undefined, policy: this.policy });
  }

  async initialize(): Promise<void> {
    // Warm the Hindsight connection in the background so the first real request
    // doesn't pay the cold-start latency. The warm-up is a cheap probe (getVersion)
    // that also ensures the bank exists. Failures are silent — the application
    // runs fine without it; it just means the first guarded action may be slower.
    if (this.memory.kind === 'hindsight') {
      this.memory.ensureBank(this.bank).catch((err: unknown) => {
        console.warn('[hindsight] warm-up bank creation failed; first request will retry:', err instanceof Error ? err.message : String(err));
      });
    }

    if (!this.database) return;
    try {
      await this.database.initialize(config.database.migrateOnStart, config.database.migrationUrl);
      if (this.memory.kind === 'hindsight' && !(await this.database.isBackfillComplete(this.bank))) {
        const pageSize = 100;
        const maxRows = 10_000;
        let offset = 0;
        let scanned = 0;
        let imported = 0;
        for (; offset < maxRows; offset += pageSize) {
          const page = await this.memory.list(this.bank, pageSize, { tags: ['kind:outcome'], offset });
          scanned += page.length;
          imported += await this.database.importOutcomes(this.bank, page);
          if (page.length < pageSize) break;
        }
        if (scanned === maxRows) {
          const overflow = await this.memory.list(this.bank, 1, { tags: ['kind:outcome'], offset: maxRows });
          if (overflow.length) throw new Error('Hindsight outcome history exceeds the 10,000-record backfill safety limit.');
        }
        await this.database.markBackfillComplete(this.bank, { scanned, imported });
        console.info('[postgres] Hindsight outcome backfill completed', { scanned, imported, bank: this.bank });
      }
      const savedSession = await this.database.loadSession();
      if (savedSession) this.session.restore(savedSession);
    } catch (error) {
      // PostgreSQL is an optional operator-mode store, never a hard dependency:
      // a missing schema, wrong role or unreachable database must degrade to the
      // process-local ledger (reported as `online: false` with a reason) rather
      // than take the whole service down. Runtime reads already guard on
      // `database.ready`, so an unready database is simply not used.
      console.error('[postgres] initialization failed; continuing on the process-local ledger', error instanceof Error ? error.message : String(error));
    }
  }

  private nextBank(): string {
    return this.sandboxBase ? `${this.sandboxBase}-${this.generation++}` : config.bankId;
  }

  /** Reset the local session while keeping the persistent Hindsight bank. */
  reset(): void {
    this.ledger.clear();
    this.approvals.clear();
    this.session.reset();
    this.bank = this.nextBank();
    this.agent = new Relapse({ bank: this.bank, memory: this.memory, ledger: this.ledger, database: this.database ?? undefined, policy: this.policy });
  }
}
