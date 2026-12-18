import { accumulate, emptyMetrics, finalize } from './metrics.js';
import type { IncidentResult, Metrics } from './types.js';

/** Tracks the interactive "fire an incident" run so the console survives a refresh. */
export class Session {
  results: IncidentResult[] = [];
  metrics: Metrics = emptyMetrics();
  /** Actions already seen failing for a given service/signature/version. */
  failed = new Set<string>();
  index = 0;

  restore(state: { results: IncidentResult[]; metrics: Metrics; failedActions: string[]; index: number }): void {
    this.results = state.results;
    this.metrics = state.metrics;
    this.failed = new Set(state.failedActions);
    this.index = state.index;
  }

  add(result: IncidentResult): void {
    this.results.push(result);
    accumulate(this.metrics, result);
    finalize(this.metrics);
  }

  reset(): void {
    this.results = [];
    this.metrics = emptyMetrics();
    this.failed = new Set<string>();
    this.index = 0;
  }
}
