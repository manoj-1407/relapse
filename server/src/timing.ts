import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Lightweight per-workflow timing collector.
 *
 * A scenario job or an incident decision runs inside one `Timing` context.
 * Every external operation (model call, Hindsight request, database write)
 * records a span into that context. The report answers "where did the time
 * go?" with counts, totals, worst cases and the slowest individual spans —
 * without logging prompts, memories or secrets.
 */

export interface TimingAggregate {
  count: number;
  totalMs: number;
  maxMs: number;
  errors: number;
}

export interface TimingSpan {
  name: string;
  /** Start offset from the start of the timed workflow, in milliseconds. */
  startMs: number;
  ms: number;
  ok: boolean;
}

export interface TimingReport {
  /** Wall time of the whole workflow (or since start when still running). */
  totalMs: number;
  operations: Record<string, TimingAggregate>;
  /** The slowest individual spans, newest/aggregated not collapsed. */
  slowest: TimingSpan[];
}

const round = (value: number): number => Math.round(value * 10) / 10;
const MAX_SPANS = 60;

export class Timing {
  readonly origin = performance.now();
  readonly startedAt = Date.now();
  private operations = new Map<string, TimingAggregate>();
  private slowest: TimingSpan[] = [];

  record(name: string, startOffsetMs: number, ms: number, ok: boolean): void {
    const current = this.operations.get(name) ?? { count: 0, totalMs: 0, maxMs: 0, errors: 0 };
    current.count += 1;
    current.totalMs += ms;
    if (ms > current.maxMs) current.maxMs = ms;
    if (!ok) current.errors += 1;
    this.operations.set(name, current);

    const span: TimingSpan = { name, startMs: round(Math.max(0, startOffsetMs)), ms: round(ms), ok };
    this.slowest.push(span);
    if (this.slowest.length > MAX_SPANS) {
      // Keep the slowest spans seen so far; tiny spans are dropped first.
      let minIndex = 0;
      for (let i = 1; i < this.slowest.length; i += 1) if (this.slowest[i]!.ms < this.slowest[minIndex]!.ms) minIndex = i;
      if (span.ms <= this.slowest[minIndex]!.ms) this.slowest.splice(this.slowest.length - 1, 1);
      else this.slowest.splice(minIndex, 1);
    }
  }

  report(totalMs?: number): TimingReport {
    const operations: Record<string, TimingAggregate> = {};
    for (const [name, value] of [...this.operations.entries()].sort((a, b) => b[1].totalMs - a[1].totalMs)) {
      operations[name] = {
        count: value.count,
        totalMs: round(value.totalMs),
        maxMs: round(value.maxMs),
        errors: value.errors,
      };
    }
    return {
      totalMs: round(totalMs ?? performance.now() - this.origin),
      operations,
      slowest: [...this.slowest].sort((a, b) => b.ms - a.ms).slice(0, 25),
    };
  }
}

const storage = new AsyncLocalStorage<Timing>();

export function newTiming(): Timing {
  return new Timing();
}

/** Run `fn` inside a timing context so nested `timed()` calls are collected. */
export function runWithTiming<T>(timing: Timing, fn: () => T): T {
  return storage.run(timing, fn);
}

export function currentTiming(): Timing | undefined {
  return storage.getStore();
}

/** Record one named async operation when a timing context is active. */
export async function timed<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const timing = storage.getStore();
  if (!timing) return fn();
  const startOffset = performance.now() - timing.origin;
  const started = performance.now();
  try {
    const result = await fn();
    timing.record(name, startOffset, performance.now() - started, true);
    return result;
  } catch (error) {
    timing.record(name, startOffset, performance.now() - started, false);
    throw error;
  }
}
