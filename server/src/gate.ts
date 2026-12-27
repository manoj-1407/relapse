/**
 * A concurrency gate and circuit breaker in front of the decision model.
 *
 * The Gemini/OpenAI free tier rate-limits hard when a room full of judges clicks
 * at once. This keeps at most `maxConcurrency` calls in flight, queues the rest
 * (so the UI can say "queued" instead of hanging), and trips a breaker after a
 * run of failures so the agent falls back to the deterministic policy instead of
 * piling more load onto a provider that is already refusing.
 */

export class GateOpenError extends Error {
  constructor(message = 'the model circuit breaker is open') {
    super(message);
    this.name = 'GateOpenError';
  }
}

export interface GateSnapshot {
  /** Model calls currently awaiting a provider response. */
  inflight: number;
  /** Callers waiting for a slot. */
  queued: number;
  /** Whether the breaker is tripped (calls short-circuit to the fallback). */
  open: boolean;
  /** Consecutive failures since the last success. */
  failures: number;
  /** Calls rejected because the breaker was open. */
  rejected: number;
}

export class LlmGate {
  private inflight = 0;
  private waiters: Array<() => void> = [];
  private failures = 0;
  private openUntil = 0;
  private rejected = 0;

  constructor(
    private readonly maxConcurrency = 4,
    private readonly failureThreshold = 3,
    private readonly cooldownMs = 30_000,
  ) {}

  get open(): boolean {
    return Date.now() < this.openUntil;
  }

  snapshot(): GateSnapshot {
    return { inflight: this.inflight, queued: this.waiters.length, open: this.open, failures: this.failures, rejected: this.rejected };
  }

  /** Run `fn` under the limit, or throw `GateOpenError` when the breaker is tripped. */
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.open) {
      this.rejected += 1;
      throw new GateOpenError();
    }
    if (this.inflight >= this.maxConcurrency) await new Promise<void>((resolve) => this.waiters.push(resolve));
    this.inflight += 1;
    try {
      return await fn();
    } finally {
      this.inflight -= 1;
      this.waiters.shift()?.();
    }
  }

  recordSuccess(): void {
    this.failures = 0;
    this.openUntil = 0;
  }

  /** Count one failed unit of work; trip the breaker at the threshold. */
  recordFailure(): void {
    this.failures += 1;
    if (this.failures >= this.failureThreshold) {
      this.openUntil = Date.now() + this.cooldownMs;
      this.failures = 0;
    }
  }
}

const positiveInt = (value: string | undefined, fallback: number): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.trunc(parsed) : fallback;
};

/** Process-wide gate behind every decision-model call. */
export const llmGate = new LlmGate(
  positiveInt(process.env.RELAPSE_LLM_CONCURRENCY, 4),
  positiveInt(process.env.RELAPSE_LLM_FAILURES, 3),
  positiveInt(process.env.RELAPSE_LLM_COOLDOWN_MS, 30_000),
);

/** Snapshot for `/api/metrics` and the SSE "queued" indicator. */
export function llmGateSnapshot(): GateSnapshot {
  return llmGate.snapshot();
}
