import { describe, expect, it } from 'vitest';
import { GateOpenError, LlmGate } from '../src/gate.js';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('LlmGate', () => {
  it('caps concurrency and reports a visible queue depth', async () => {
    const gate = new LlmGate(2, 3, 1000);
    let active = 0;
    let peak = 0;
    const job = () =>
      gate.run(async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 10));
        active -= 1;
      });

    const all = Promise.all([job(), job(), job(), job(), job()]);
    await tick();
    expect(gate.snapshot().inflight).toBe(2);
    expect(gate.snapshot().queued).toBe(3);

    await all;
    expect(peak).toBe(2);
    expect(gate.snapshot()).toMatchObject({ inflight: 0, queued: 0 });
  });

  it('trips the breaker after the failure threshold and short-circuits', async () => {
    const gate = new LlmGate(1, 2, 60_000);
    gate.recordFailure();
    expect(gate.open).toBe(false);
    gate.recordFailure();
    expect(gate.open).toBe(true);

    await expect(gate.run(async () => 1)).rejects.toBeInstanceOf(GateOpenError);
    expect(gate.snapshot().rejected).toBe(1);

    // A single success closes the breaker again.
    gate.recordSuccess();
    expect(gate.open).toBe(false);
    await expect(gate.run(async () => 42)).resolves.toBe(42);
  });
});
