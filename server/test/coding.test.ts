import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Relapse } from '../src/agent.js';
import {
  allocateSandbox,
  applyApproach,
  assertSafeCommand,
  heuristicProposer,
  loadRecording,
  loadRepo,
  loadRepos,
  recordingPath,
  renderCodingMarkdown,
  runCodingDemo,
  runTests,
} from '../src/coding.js';
import { Ledger } from '../src/ledger.js';
import { OfflineMemory } from '../src/memory.js';
import type { CodingDemo } from '../src/coding.js';

const repos = loadRepos();
const byId = (id: string) => {
  const entry = repos.find((r) => r.repo.id === id);
  if (!entry) throw new Error(`fixture "${id}" is missing`);
  return entry;
};

function scratch(): string {
  return mkdtempSync(join(tmpdir(), 'relapse-coding-test-'));
}

describe('assertSafeCommand', () => {
  it('accepts the node test runner', () => {
    expect(() => assertSafeCommand(['node', '--test'])).not.toThrow();
  });

  it('rejects non-arrays, empties and non-strings', () => {
    expect(() => assertSafeCommand('node --test')).toThrow(/array of strings/);
    expect(() => assertSafeCommand([])).toThrow(/array of strings/);
    expect(() => assertSafeCommand(['node', 42])).toThrow(/array of strings/);
  });

  it('rejects any binary other than node', () => {
    expect(() => assertSafeCommand(['npm', 'test'])).toThrow(/"node" binary/);
    expect(() => assertSafeCommand(['/usr/bin/bash', '-c', 'x'])).toThrow(/"node" binary/);
  });

  it('rejects package managers, network clients and shells as arguments', () => {
    expect(() => assertSafeCommand(['node', 'node_modules/.bin/git'])).toThrow(/forbidden binary/);
    expect(() => assertSafeCommand(['node', 'curl.exe'])).toThrow(/forbidden binary/);
  });

  it('rejects shell metacharacters in any argument', () => {
    expect(() => assertSafeCommand(['node', '--test', 'a|b'])).toThrow(/metacharacters/);
    expect(() => assertSafeCommand(['node', '--test', '$(rm -rf /)'])).toThrow(/metacharacters/);
  });
});

describe('loadRepo / loadRepos', () => {
  it('loads the fixture set, sorted, each with a timeline and candidate patches', () => {
    expect(repos.length).toBeGreaterThanOrEqual(5);
    const ids = repos.map((r) => r.repo.id);
    expect([...ids].sort()).toEqual(ids);
    for (const { repo } of repos) {
      expect(repo.timeline.length).toBeGreaterThan(0);
      expect(repo.approaches.length).toBeGreaterThan(0);
      expect(repo.signature.length).toBeGreaterThan(0);
    }
  });

  it('rejects a checkout whose test command is not the node binary', () => {
    const dir = scratch();
    writeFileSync(join(dir, 'meta.json'), JSON.stringify({
      id: 'bad', title: 'bad', signature: 'bad', symptom: 'bad',
      timeline: ['v1'], testCommand: ['npm', 'test'], approaches: [{ id: 'x', label: 'x', plausibility: 1 }],
    }));
    expect(() => loadRepo(dir)).toThrow(/"node" binary/);
  });
});

describe('sandbox isolation', () => {
  it('copies a version into a throwaway directory and cleans it up', () => {
    const { dir } = byId('leaky-handle');
    const sandbox = allocateSandbox(dir, 'v1');
    expect(existsSync(sandbox.dir)).toBe(true);
    expect(sandbox.dir.startsWith(dir)).toBe(false);
    sandbox.cleanup();
    expect(existsSync(sandbox.dir)).toBe(false);
  });

  it('refuses to run a task inside the repository root', () => {
    const { dir } = byId('leaky-handle');
    expect(() => allocateSandbox(dir, 'v1', tmpdir())).toThrow(/inside the repository/);
  });

  it('refuses a patch that would create a file that does not exist', () => {
    const { dir, repo } = byId('leaky-handle');
    const approach = repo.approaches[0]?.id;
    expect(approach).toBeTruthy();
    const empty = scratch();
    expect(() => applyApproach(dir, approach as string, empty)).toThrow(/would create/);
  });
});

describe('runTests', () => {
  it('runs the fixture test command and reports the real exit code', async () => {
    const { dir, repo } = byId('leaky-handle');
    const sandbox = allocateSandbox(dir, 'v1');
    try {
      const result = await runTests(repo.testCommand, sandbox.dir, 20_000);
      expect(result.timedOut).toBe(false);
      // v1 ships the bug, so the suite must fail before any patch is applied.
      expect(result.exitCode).not.toBe(0);
    } finally {
      sandbox.cleanup();
    }
  });
});

describe('the guarded loop, across a recurring episode', () => {
  it('re-blocks a known-bad patch on the second episode instead of re-running it', async () => {
    // leaky-handle v1: plausibility 1 and 2 both fail, 3 passes. A second episode
    // is the same problem recurring — exactly where memory should matter.
    const agent = new Relapse({ bank: 'coding-test', memory: new OfflineMemory(), ledger: new Ledger() });
    const demo = await runCodingDemo({
      agent,
      repos: [byId('leaky-handle')],
      sessions: 2,
      proposer: heuristicProposer,
      maxAttempts: 4,
    });

    const naive = demo.runs[0];
    const guard = demo.runs[1];
    if (!naive || !guard) throw new Error('both arms must be present');
    expect(naive.mode).toBe('naive');
    expect(guard.mode).toBe('guard');

    // Both arms solve both episodes.
    expect(naive.totals.green).toBe(2);
    expect(guard.totals.green).toBe(2);

    // The stateless arm re-runs both patches it already knows fail; the guarded
    // arm blocks them before a single test runs, so it needs fewer test runs.
    expect(naive.totals.repeatedFailedPatches).toBe(2);
    expect(guard.totals.repeatedFailedPatches).toBe(0);
    expect(guard.totals.blockedByMemory).toBe(2);
    expect(guard.totals.testRuns).toBeLessThan(naive.totals.testRuns);
  }, 60_000);
});

describe('reporting and recordings', () => {
  it('renders the offline banner and the metrics that move', () => {
    const demo: CodingDemo = {
      generatedAt: '2026-12-27T00:00:00.000Z',
      backend: 'offline',
      proposer: 'heuristic',
      model: 'offline-heuristic',
      repos: ['leaky-handle'],
      runs: [
        { mode: 'naive', episodes: [], totals: { episodes: 2, green: 2, attempts: 6, testRuns: 6, blockedByMemory: 0, staleSkipped: 0, repeatedFailedPatches: 2, obsoleteFixApplied: 1, tokens: 0, wallMs: 10 } },
        { mode: 'guard', episodes: [], totals: { episodes: 2, green: 2, attempts: 6, testRuns: 4, blockedByMemory: 2, staleSkipped: 0, repeatedFailedPatches: 0, obsoleteFixApplied: 0, tokens: 0, wallMs: 10 } },
      ],
    };
    const markdown = renderCodingMarkdown(demo);
    expect(markdown).toContain('OFFLINE RUN');
    expect(markdown).toContain('Blocked by memory');
    expect(markdown).toContain('Repeated failed patches');
  });

  it('finds no recording in an empty directory and reads the newest otherwise', () => {
    const empty = scratch();
    expect(loadRecording(empty)).toBeNull();
    const dated = recordingPath('2026-12-27');
    expect(dated.endsWith(join('docs', 'experiments', 'coding-agent-2026-12-27.json'))).toBe(true);
  });
});
