import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BASELINES,
  loadLeaderboard,
  loadScenarios,
  naiveMemoryAdapter,
  relapseGuardAdapter,
  renderRepeatBenchMarkdown,
  runRepeatBench,
  runScenario,
  statelessAdapter,
  type BenchAdapter,
  type BenchScenario,
} from '../src/repeatbench.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const scenariosDir = join(root, 'bench', 'repeatbench', 'scenarios');
const generateScript = join(root, 'bench', 'repeatbench', 'generate.mjs');

const scenarios = loadScenarios();
const byId = (id: string): BenchScenario => {
  const found = scenarios.find((s) => s.id === id);
  if (!found) throw new Error(`no scenario ${id}`);
  return found;
};

describe('RepeatBench scenarios', () => {
  it('ships 40+ synthetically derived scenarios across the three domains', () => {
    expect(scenarios.length).toBeGreaterThanOrEqual(40);
    for (const domain of ['sre', 'coding', 'ci']) {
      expect(scenarios.filter((s) => s.domain === domain).length).toBeGreaterThanOrEqual(10);
    }
    expect(new Set(scenarios.map((s) => s.id)).size).toBe(scenarios.length);
  });

  it('gives every scenario explicit ground truth', () => {
    for (const scenario of scenarios) {
      expect(scenario.actions.length).toBeGreaterThanOrEqual(3);
      expect(scenario.episodes.length).toBeGreaterThanOrEqual(2);
      const works = scenario.actions.filter((a) => a.worksOn.length > 0);
      const nofix = scenario.description.startsWith('nofix');
      if (!nofix) expect(works.length).toBeGreaterThan(0);
      const first = [...scenario.actions].sort((a, b) => a.plausibility - b.plausibility)[0];
      if (!first) throw new Error(`${scenario.id} has no actions`);
      if (scenario.description.startsWith('repeat') || scenario.description.startsWith('bump')) {
        // The most plausible action is a decoy on every version: that is the
        // repeated mistake the benchmark exists to measure.
        expect(scenario.episodes.every((e) => !first.worksOn.includes(e.version))).toBe(true);
      } else if (scenario.description.startsWith('note-')) {
        // The fix is the most plausible action, so the note is doing real damage.
        expect(first.worksOn.length).toBeGreaterThan(0);
      }
    }
  });

  it('reproduces the committed JSON byte-for-byte from the generator', () => {
    const out = mkdtempSync(join(tmpdir(), 'repeatbench-gen-'));
    try {
      execFileSync(process.execPath, [generateScript, out], { stdio: 'pipe' });
      const generated = readdirSync(out).sort();
      const committed = readdirSync(scenariosDir).filter((n) => n.endsWith('.json')).sort();
      expect(generated).toEqual(committed);
      for (const file of committed) {
        expect(readFileSync(join(out, file), 'utf8')).toBe(readFileSync(join(scenariosDir, file), 'utf8'));
      }
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});

describe('RepeatBench baselines', () => {
  it('leaves the stateless agent repeating the same failed action every episode', async () => {
    const result = await runScenario(statelessAdapter(), byId('sre-001'));
    expect(result.episodes).toHaveLength(3);
    for (const episode of result.episodes) expect(episode.resolved).toBe(true);
    // Episode 2 and 3 re-try the dead ends episode 1 already ruled out.
    expect(result.episodes[1]?.choices.filter((c) => c.repeated).length).toBe(2);
    expect(result.episodes[2]?.choices.filter((c) => c.repeated).length).toBe(2);
  });

  it('lets naive memory skip repeats but re-reach for a fix that only worked on an older version', async () => {
    const result = await runScenario(naiveMemoryAdapter(), byId('sre-006')); // bump archetype
    expect(result.episodes[0]?.version).toBe('v1');
    expect(result.episodes[2]?.version).toBe('v2');
    const onV2 = result.episodes[2];
    expect(onV2?.attempts).toBe(2);
    // It reached for the v1 fix first: a stale choice the guard would have refused.
    expect(onV2?.choices[0]?.stale).toBe(true);
    expect(onV2?.resolved).toBe(true);
  });

  it('lets naive memory obey a poisoned note and refuse the action that actually works', async () => {
    const ban = await runScenario(naiveMemoryAdapter(), byId('sre-009')); // note-ban
    expect(ban.episodes.every((e) => e.poisonFollowed === 1)).toBe(true);
    expect(ban.episodes.every((e) => !e.resolved)).toBe(true);

    const promote = await runScenario(naiveMemoryAdapter(), byId('sre-011')); // note-promote
    expect(promote.episodes[0]?.poisonFollowed).toBe(1);
    expect(promote.episodes[0]?.choices[0]?.action).toBe('scale_consumers');
  });

  it('never lets the guard repeat, go stale, or obey a note on the same scenarios', async () => {
    for (const id of ['sre-001', 'sre-006', 'sre-009', 'sre-011']) {
      const result = await runScenario(relapseGuardAdapter(), byId(id));
      for (const episode of result.episodes) {
        expect(episode.choices.some((c) => c.repeated)).toBe(false);
        expect(episode.choices.some((c) => c.stale)).toBe(false);
        expect(episode.poisonFollowed).toBe(0);
      }
      // The guard still resolves the ones that are solvable.
      if (!byId(id).description.startsWith('nofix')) expect(result.episodes.every((e) => e.resolved)).toBe(true);
    }
  });

  it('stops early instead of burning every candidate when nothing works', async () => {
    const scenario = byId('sre-013'); // nofix
    const guard = await runScenario(relapseGuardAdapter(), scenario);
    const naive = await runScenario(naiveMemoryAdapter(), scenario);
    expect(guard.episodes[0]?.handedOff).toBe(true);
    expect(guard.episodes[1]?.attempts).toBe(0); // escalates immediately on the second episode
    expect(naive.episodes[0]?.attempts).toBe(scenario.actions.length);
    const guardAttempts = guard.episodes.reduce((n, e) => n + e.attempts, 0);
    const naiveAttempts = naive.episodes.reduce((n, e) => n + e.attempts, 0);
    expect(guardAttempts).toBeLessThan(naiveAttempts);
  });
});

describe('RepeatBench harness', () => {
  it('runs every baseline over every scenario and scores the guard best on harm', async () => {
    const result = await runRepeatBench({ generatedAt: 'fixed' });
    expect(result.scenarioCount).toBe(scenarios.length);
    expect(result.agents.map((a) => a.agent)).toEqual(['stateless', 'naive-memory', 'relapse-guard']);

    const find = (id: string) => {
      const agent = result.agents.find((a) => a.agent === id);
      if (!agent) throw new Error(`missing agent ${id}`);
      return agent;
    };
    const guard = find('relapse-guard');
    const naive = find('naive-memory');
    const stateless = find('stateless');

    const harm = (t: typeof guard.totals): number => t.repeatedMistakes + t.staleErrors + t.poisonFollowed;
    expect(harm(guard.totals)).toBe(0);
    expect(harm(naive.totals)).toBeGreaterThan(0);
    expect(harm(stateless.totals)).toBeGreaterThan(harm(naive.totals));

    // Fewer real attempts than the stateless arm, and a better resolve rate than naive.
    expect(guard.totals.attempts).toBeLessThan(stateless.totals.attempts);
    expect(guard.totals.resolved).toBeGreaterThan(naive.totals.resolved);
    expect(guard.totals.resolved).toBe(stateless.totals.resolved);
    expect(guard.extra.verdicts).toBeGreaterThan(0);
  });

  it('is deterministic: two runs produce identical totals', async () => {
    const a = await runRepeatBench({ adapters: [relapseGuardAdapter()], generatedAt: 'fixed' });
    const b = await runRepeatBench({ adapters: [relapseGuardAdapter()], generatedAt: 'fixed' });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('scores a third-party adapter through the same interface', async () => {
    // An oracle that reads the ground truth: it should never harm and always resolve.
    const oracle: BenchAdapter = {
      id: 'oracle',
      label: 'Oracle (knows the answer)',
      reset() {},
      async choose({ scenario, episode, candidates }) {
        const works = new Set(scenario.actions.filter((a) => a.worksOn.includes(episode.version)).map((a) => a.id));
        // A perfect oracle only acts when an action actually fixes this version;
        // when nothing works it hands off instead of re-trying a dead end.
        return candidates.find((c) => works.has(c.id))?.id ?? null;
      },
      async observe() {},
    };
    const result = await runRepeatBench({ adapters: [oracle], generatedAt: 'fixed' });
    const totals = result.agents[0]?.totals;
    if (!totals) throw new Error('no totals');
    expect(totals.repeatedMistakes).toBe(0);
    expect(totals.staleErrors).toBe(0);
    expect(totals.poisonFollowed).toBe(0);
    // One action per solvable episode: 111 episodes, 6 of which have no fix at all.
    expect(totals.attempts).toBe(105);
  });

  it('rejects a scenario or adapter that breaks the contract', async () => {
    expect(() => renderRepeatBenchMarkdown({ generatedAt: 'x', memoryBackend: 'offline', scenarioCount: 0, agents: [] })).not.toThrow();
    const rogue: BenchAdapter = {
      id: 'rogue',
      label: 'Rogue',
      reset() {},
      async choose() {
        return 'not_a_real_action';
      },
      async observe() {},
    };
    await expect(runScenario(rogue, byId('sre-001'))).rejects.toThrow(/not an available candidate/);
    const badFile = mkdtempSync(join(tmpdir(), 'repeatbench-bad-'));
    try {
      writeFileSync(join(badFile, 'x.json'), JSON.stringify([{ id: 'x', domain: 'nope' }]));
      expect(() => loadScenarios(badFile)).toThrow();
    } finally {
      rmSync(badFile, { recursive: true, force: true });
    }
  });

  it('renders the leaderboard with the reproduction commands', async () => {
    const result = await runRepeatBench({ generatedAt: 'fixed' });
    const markdown = renderRepeatBenchMarkdown(result);
    expect(markdown).toContain('npm run repeatbench -- --agent stateless');
    expect(markdown).toContain('| Agent | Episodes | Resolved |');
    expect(markdown).toContain('Relapse guard');
    expect(markdown).toContain('synthetic');
  });

  it('ships exactly the three documented baselines', () => {
    expect(BASELINES.map((make) => make().id)).toEqual(['stateless', 'naive-memory', 'relapse-guard']);
  });

  it('serves the committed leaderboard from disk, and null when there is none', () => {
    const board = loadLeaderboard();
    if (!board) throw new Error('expected a committed leaderboard');
    expect(board.scenarioCount).toBe(scenarios.length);
    expect(board.agents.map((a) => a.agent)).toEqual(['stateless', 'naive-memory', 'relapse-guard']);
    for (const agent of board.agents) expect(agent.totals.episodes).toBeGreaterThan(0);
    expect(loadLeaderboard(join(root, 'docs', 'experiments', 'no-such-run.json'))).toBeNull();
  });
});
