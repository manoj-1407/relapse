import { Relapse } from './agent.js';
import { config } from './config.js';
import { Ledger } from './ledger.js';
import type { MemoryBackend } from './memory.js';
import { getMemory } from './memory.js';
import { Session } from './session.js';

/** Mutable application context: memory backend, exact ledger, session, and the agent. */
export class Context {
  readonly memory: MemoryBackend = getMemory();
  readonly ledger = new Ledger();
  readonly session = new Session();
  bank: string;
  agent: Relapse;

  constructor() {
    this.bank = Context.newBank();
    this.agent = new Relapse({ bank: this.bank, memory: this.memory, ledger: this.ledger });
  }

  private static newBank(): string {
    return config.bankId;
  }

  /** Reset the local session while keeping the persistent Hindsight bank. */
  reset(): void {
    this.ledger.clear();
    this.session.reset();
    this.bank = Context.newBank();
    this.agent = new Relapse({ bank: this.bank, memory: this.memory, ledger: this.ledger });
  }
}
