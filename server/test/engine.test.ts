import { describe, expect, it } from 'vitest';
import { runScenario } from '../src/engine.js';
import { OfflineMemory } from '../src/memory.js';
import { scenarioById } from '../src/scenarios.js';

describe('engine · scenario learning curve (offline, deterministic)', () => {
  it('the memory agent beats the stateless agent without ever repeating a mistake', async () => {
    const scenario = scenarioById('migration')!;
    const run = await runScenario({ memory: new OfflineMemory(), baseBank: 'engine-test' }, scenario);

    const off = run.off.metrics;
    const on = run.on.metrics;

    // Both agents face the exact same timeline.
    expect(off.incidents).toBe(scenario.timeline.length);
    expect(on.incidents).toBe(scenario.timeline.length);

    // Memory wins decisively.
    expect(on.ok).toBeGreaterThan(off.ok);
    expect(on.mttrMin).toBeLessThan(off.mttrMin);
    expect(on.firstTrySuccess).toBeGreaterThan(off.firstTrySuccess);

    // The whole point of the product: memory never lets the agent repeat a mistake.
    expect(on.repeatMistakes).toBe(0);
    // The stateless agent has no memory to learn from, so it does repeat itself.
    expect(off.repeatMistakes).toBeGreaterThan(0);

    // Every memory-agent decision consulted memory.
    expect(on.memoryHits).toBe(on.incidents);
    expect(on.memoryHitRate).toBe(1);

    // Series is aligned to the timeline for the charts.
    expect(run.on.series).toHaveLength(scenario.timeline.length);
    expect(run.off.series).toHaveLength(scenario.timeline.length);
  });

  it('both scripted scenarios run end to end', async () => {
    for (const id of ['migration', 'onboarding']) {
      const scenario = scenarioById(id)!;
      const run = await runScenario({ memory: new OfflineMemory(), baseBank: `engine-${id}` }, scenario);
      expect(run.id).toBe(id);
      expect(run.off.results).toHaveLength(scenario.timeline.length);
      expect(run.on.results).toHaveLength(scenario.timeline.length);
      expect(run.on.metrics.repeatMistakes).toBe(0);
    }
  });
});
