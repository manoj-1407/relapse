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
  /** 
   * Persistence key for this context's interactive session. The operator session
   * uses 'public-demo'; each visitor sandbox uses 'visitor:<cookie id>' so two
   * visitors never read each other's incident history from PostgreSQL.
   */
  readonly sessionKey: string;
  /** Scope that isolates approval rows between the operator and visitors. */
  readonly approvalScope: string;
  private readonly sandboxBase: string | null;
  private generation = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private databaseRetrying: Promise<boolean> | null = null;
  private databaseLastAttemptAt = 0;
  private databaseRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private databaseRetryCount = 0;
  bank: string;
  agent: Relapse;

  constructor(opts: {
    sandbox?: { memory: MemoryBackend; visitor: string };
    /** Shared pool supplied by the root context; sandboxes never own a pool. */
    database?: Database | null;
    sessionKey?: string;
    approvalScope?: string;
  } = {}) {
    this.memory = opts.sandbox?.memory ?? getMemory();
    this.sessionKey = opts.sessionKey ?? (opts.sandbox ? `visitor:${opts.sandbox.visitor}` : 'public-demo');
    this.approvalScope = opts.approvalScope ?? (opts.sandbox ? `visitor:${opts.sandbox.visitor}` : 'operator');
    const injected = opts.database !== undefined;
    this.database = injected
      ? opts.database ?? null
      : opts.sandbox
        ? null
        : config.database.url
          ? new Database(config.database.url)
          : null;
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
    this.databaseLastAttemptAt = Date.now();
    await this.setupDatabase();
  }

  /**
   * Retry a failed PostgreSQL initialization. A database that is briefly
   * unreachable at boot (cold start, network blip, waking serverless database)
   * must recover without a process restart. Bounded by a cooldown so probes do
   * not hammer a down database; concurrent callers share one attempt.
   */
  async retryDatabase(minIntervalMs = 0): Promise<boolean> {
    if (!this.database || this.database.ready) return Boolean(this.database?.ready);
    if (this.databaseRetrying) return this.databaseRetrying;
    const now = Date.now();
    if (minIntervalMs > 0 && now - this.databaseLastAttemptAt < minIntervalMs) return false;
    this.databaseLastAttemptAt = now;
    this.databaseRetrying = this.setupDatabase().finally(() => {
      this.databaseRetrying = null;
    });
    return this.databaseRetrying;
  }

  private async setupDatabase(): Promise<boolean> {
    if (!this.database) return false;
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
      await this.restoreSession();
      this.databaseRetryCount = 0;
      return true;
    } catch (error) {
      // PostgreSQL is an optional operator-mode store, never a hard dependency:
      // a missing schema, wrong role or unreachable database must degrade to the
      // process-local ledger (reported as `online: false` with a reason) rather
      // than take the whole service down. Runtime reads already guard on
      // `database.ready`, so an unready database is simply not used.
      console.error('[postgres] initialization failed; continuing on the process-local ledger', error instanceof Error ? error.message : String(error));
      this.scheduleDatabaseRetry();
      return false;
    }
  }

  private scheduleDatabaseRetry(): void {
    if (this.databaseRetryTimer) return;
    // 30 s, 60 s, 2 min, 4 min, then every 5 min. Timers are unref'ed so they
    // never keep a process alive on shutdown.
    const delay = Math.min(30_000 * 2 ** Math.min(this.databaseRetryCount, 4), 5 * 60_000);
    this.databaseRetryCount += 1;
    this.databaseRetryTimer = setTimeout(() => {
      this.databaseRetryTimer = null;
      void this.retryDatabase();
    }, delay);
    this.databaseRetryTimer.unref?.();
  }

  /** Restore saved interactive-session state from PostgreSQL when it is ready. */
  async restoreSession(): Promise<boolean> {
    if (!this.database?.ready) return false;
    try {
      const saved = await this.database.loadSession(this.sessionKey);
      if (saved) this.session.restore(saved);
      return Boolean(saved);
    } catch (error) {
      console.error('[postgres] session restore failed', { sessionKey: this.sessionKey, message: error instanceof Error ? error.message : String(error) });
      return false;
    }
  }

  /**
   * Persist the interactive session. Never throws: the decision has already
   * succeeded, so a transient database error is logged rather than turned into a
   * failed incident response. The live session keeps accumulating in memory.
   */
  async persistSession(): Promise<void> {
    if (!this.database?.ready) return;
    try {
      await this.database.persistSession(
        {
          results: this.session.results,
          metrics: this.session.metrics,
          failedActions: [...this.session.failed],
          index: this.session.index,
        },
        this.sessionKey,
      );
    } catch (error) {
      console.error('[postgres] session persist failed', { sessionKey: this.sessionKey, message: error instanceof Error ? error.message : String(error) });
    }
  }

  /** Remove a persisted session (used by "start fresh" for one visitor). */
  async clearPersistedSession(): Promise<void> {
    if (!this.database?.ready) return;
    try {
      await this.database.clearSession(this.sessionKey);
    } catch (error) {
      console.error('[postgres] session clear failed', { sessionKey: this.sessionKey, message: error instanceof Error ? error.message : String(error) });
    }
  }

  /**
   * Serialize session mutations so concurrent requests for the same visitor
   * cannot read the same index, overwrite each other's snapshot, or persist an
   * out-of-order state. Different contexts (different visitors) stay parallel.
   */
  runExclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.then(() => undefined, () => undefined);
    return run;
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
