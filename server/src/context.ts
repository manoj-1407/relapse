import { Relapse } from './agent.js';
import { config } from './config.js';
import { Ledger } from './ledger.js';
import type { MemoryBackend } from './memory.js';
import { getMemory } from './memory.js';
import { Session } from './session.js';
import { Database } from './database.js';

/** Mutable application context: memory backend, exact ledger, session, and the agent. */
export class Context {
  readonly memory: MemoryBackend = getMemory();
  readonly ledger = new Ledger();
  readonly session = new Session();
  readonly database = config.database.url ? new Database(config.database.url) : null;
  bank: string;
  agent: Relapse;

  constructor() {
    this.bank = Context.newBank();
    this.agent = new Relapse({ bank: this.bank, memory: this.memory, ledger: this.ledger, database: this.database ?? undefined });
  }

  async initialize(): Promise<void> {
    if (!this.database) return;
    try {
      await this.database.initialize(config.database.migrateOnStart, config.database.migrationUrl);
      if (this.memory.kind === 'hindsight' && !(await this.database.isBackfillComplete(this.bank))) {
        const pageSize = 200;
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
      console.error('[postgres] initialization failed', error instanceof Error ? error.message : String(error));
      throw error;
    }
  }

  private static newBank(): string {
    return config.bankId;
  }

  /** Reset the local session while keeping the persistent Hindsight bank. */
  reset(): void {
    this.ledger.clear();
    this.session.reset();
    this.bank = Context.newBank();
    this.agent = new Relapse({ bank: this.bank, memory: this.memory, ledger: this.ledger, database: this.database ?? undefined });
  }
}
