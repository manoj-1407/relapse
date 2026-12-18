import type { Outcome, OutcomeMemory } from './types.js';

export interface LedgerRow {
  id: string;
  serviceId: string;
  signatureId: string;
  version: string;
  action: string;
  outcome: Outcome;
  at: string;
}

/**
 * A tiny append-only ledger that mirrors every outcome retained to Hindsight.
 * Hindsight gives the agent *semantic* memory (it can generalise and reason in
 * natural language); the ledger gives it an exact, deterministic record so a
 * ban can never be missed because a recall came back fuzzy. Belt and braces.
 */
export class Ledger {
  private rows: LedgerRow[] = [];
  private seq = 0;

  add(row: Omit<LedgerRow, 'id'>): OutcomeMemory {
    const id = `mem_${(++this.seq).toString().padStart(5, '0')}`;
    const full: LedgerRow = { id, ...row };
    this.rows.push(full);
    return { ...full, tier: 'experience' } as OutcomeMemory;
  }

  /** Outcomes recorded for one service + signature (optionally one version). */
  history(serviceId: string, signatureId: string, version?: string): LedgerRow[] {
    return this.rows.filter(
      (r) => r.serviceId === serviceId && r.signatureId === signatureId && (!version || r.version === version),
    );
  }

  /** Outcomes recorded for a signature + version across *all* services. */
  crossService(signatureId: string, version: string, excludeService: string): LedgerRow[] {
    return this.rows.filter((r) => r.signatureId === signatureId && r.version === version && r.serviceId !== excludeService);
  }

  all(): LedgerRow[] {
    return [...this.rows];
  }

  get size(): number {
    return this.rows.length;
  }

  clear(): void {
    this.rows = [];
    this.seq = 0;
  }
}

export const ledger = new Ledger();
