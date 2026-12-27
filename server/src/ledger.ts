import type { Outcome, OutcomeMemory } from './types.js';

/** How a row entered memory: an agent's guard loop, a human, or an ingest job. */
export type MemorySource = 'agent' | 'human' | 'ingest';

/**
 * Who or what recorded a row, and how much was scrubbed on the way in. Every
 * outcome carries this so a belief can always be traced back to its origin.
 */
export interface Provenance {
  /** The actor that recorded the row — an agent id, an operator, or an ingest job. */
  recordedBy: string;
  source: MemorySource;
  /** Count of secrets/PII redacted from the stored text before it was retained. */
  redactions: number;
}

export interface LedgerRow {
  id: string;
  serviceId: string;
  signatureId: string;
  version: string;
  action: string;
  outcome: Outcome;
  at: string;
  /** Who/what recorded it, from where, and how many secrets were scrubbed. */
  provenance: Provenance;
}

const UNATTRIBUTED: Provenance = { recordedBy: 'unattributed', source: 'ingest', redactions: 0 };

/**
 * A tiny append-only ledger that mirrors every outcome retained to Hindsight.
 * Hindsight gives the agent *semantic* memory (it can generalise and reason in
 * natural language); the ledger gives it an exact, deterministic record so a
 * ban can never be missed because a recall came back fuzzy. Belt and braces.
 */
export class Ledger {
  private rows: LedgerRow[] = [];
  private seq = 0;
  private reverifiedAtById = new Map<string, string>();

  add(row: Omit<LedgerRow, 'id' | 'provenance'> & { provenance?: Provenance }): OutcomeMemory {
    const id = `mem_${(++this.seq).toString().padStart(5, '0')}`;
    const full: LedgerRow = { id, ...row, provenance: row.provenance ?? UNATTRIBUTED };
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

  /**
   * Record that a human re-confirmed a row still holds. This does not fabricate a
   * new outcome; it resets the freshness clock so the belief stays `verified`, and
   * the lifecycle report shows the re-verification as an operator action.
   */
  reverify(id: string, at = new Date().toISOString()): boolean {
    if (!this.rows.some((row) => row.id === id)) return false;
    this.reverifiedAtById.set(id, at);
    return true;
  }

  /** Row id -> the time an operator last re-verified it. */
  reverifications(): Map<string, string> {
    return new Map(this.reverifiedAtById);
  }

  get size(): number {
    return this.rows.length;
  }

  clear(): void {
    this.rows = [];
    this.seq = 0;
    this.reverifiedAtById.clear();
  }
}

export const ledger = new Ledger();
