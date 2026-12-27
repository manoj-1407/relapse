/**
 * The coding-agent demo: a real agent loop, not a simulator.
 *
 * A coding agent is asked to make a failing test suite pass. Each attempt copies
 * the project to a throwaway directory, applies one candidate patch, runs the
 * project's own test command, and records what actually happened. Nothing is
 * simulated: the exit code of a real test run decides pass/fail, and the patch
 * that "works" is discovered, never declared.
 *
 * The point of the demo is the loop it is measured against. Both arms of the
 * comparison use the same proposal order and the same within-episode scratchpad
 * (the minimum any agent has). They differ in exactly one way: the guarded arm
 * asks `Relapse.guard` before it applies a patch and records every outcome, so
 * it remembers across episodes and across versions; the stateless arm does not.
 *
 * Safety: every run happens in a fresh temp directory outside the repository,
 * the test command must be the `node` binary (no shell, no package managers,
 * no network clients), each run has a hard timeout, and an approach may only
 * overwrite files that already exist in the checkout. The repository is never
 * written to.
 */
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Relapse } from './agent.js';
import { config } from './config.js';
import { chatJson } from './llm.js';
import { memoryMode } from './memory.js';
import type { GuardVerdict } from './types.js';

export interface CodingApproach {
  id: string;
  label: string;
  /** 1 = the change an engineer reaches for first. Ordering only; correctness is the tests' job. */
  plausibility: number;
}

export interface CodingRepo {
  id: string;
  title: string;
  signature: string;
  symptom: string;
  /** Version steps, in order. More than one models a version bump mid-story. */
  timeline: string[];
  testCommand: string[];
  approaches: CodingApproach[];
}

export interface CodingAttempt {
  n: number;
  approach: string;
  label: string;
  /** The guard's verdict, or 'none' when the arm runs without a guard. */
  verdict: GuardVerdict | 'none';
  /** False when memory refused the patch, so it was never applied and never ran. */
  applied: boolean;
  passed: boolean;
  exitCode: number | null;
  timedOut: boolean;
  ms: number;
  output: string;
  /** Why the proposer chose this patch. */
  decision: string;
}

export interface CodingEpisode {
  repo: string;
  title: string;
  version: string;
  episode: number;
  green: boolean;
  attempts: number;
  testRuns: number;
  blockedByMemory: number;
  staleSkipped: number;
  /** Patches applied that had already failed for this repo in an earlier episode. */
  repeatedFailedPatches: number;
  /** Patches applied that memory knew only ever worked on another version. */
  obsoleteFixApplied: number;
  tokens: number;
  wallMs: number;
  list: CodingAttempt[];
}

export interface CodingTotals {
  episodes: number;
  green: number;
  attempts: number;
  testRuns: number;
  blockedByMemory: number;
  staleSkipped: number;
  repeatedFailedPatches: number;
  obsoleteFixApplied: number;
  tokens: number;
  wallMs: number;
}

export interface CodingRun {
  mode: 'naive' | 'guard';
  episodes: CodingEpisode[];
  totals: CodingTotals;
}

export interface CodingDemo {
  generatedAt: string;
  backend: 'hindsight' | 'offline';
  proposer: 'model' | 'heuristic';
  model: string;
  repos: string[];
  runs: CodingRun[];
}

export type CodingEvent =
  | { type: 'mode'; mode: 'naive' | 'guard'; label: string }
  | { type: 'repo'; repo: string; title: string; episode: number; version: string }
  | { type: 'attempt'; repo: string; episode: number; version: string; attempt: CodingAttempt }
  | { type: 'episode'; episode: CodingEpisode }
  | { type: 'totals'; mode: 'naive' | 'guard'; totals: CodingTotals }
  | { type: 'done'; demo: CodingDemo };

// ── Locating the fixtures ────────────────────────────────────────────────────

const serverDir = fileURLToPath(new URL('..', import.meta.url));
/** Repository root, resolved from this file, so the CLI and the server agree. */
export const repoRoot = resolve(serverDir, '..');
export const defaultReposRoot = join(repoRoot, 'examples', 'coding-agent', 'repos');
export const defaultRecordingsDir = join(repoRoot, 'docs', 'experiments');

const MAX_OUTPUT = 4000;
const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_MAX_ATTEMPTS = 6;

// ── Loading and validating a toy repository ──────────────────────────────────

/** Binaries a test command may never invoke, even transitively. */
const FORBIDDEN_BINARIES = new Set([
  'npm', 'npx', 'yarn', 'pnpm', 'corepack', 'git', 'ssh', 'scp', 'sftp', 'curl', 'wget',
  'rm', 'rmdir', 'del', 'sh', 'bash', 'zsh', 'fish', 'powershell', 'pwsh', 'cmd', 'python', 'python3', 'sudo',
]);

/**
 * A test command runs from a fixture, so the whole command line is a trust
 * boundary. It must be argv (never a shell string), it must be the `node`
 * binary, and no argument may name a package manager, a network client or a
 * shell metacharacter.
 */
export function assertSafeCommand(argv: unknown): asserts argv is string[] {
  if (!Array.isArray(argv) || argv.length === 0 || argv.some((arg) => typeof arg !== 'string')) {
    throw new Error('testCommand must be a non-empty array of strings');
  }
  const [binary, ...args] = argv as string[];
  if (binary !== 'node') throw new Error(`testCommand must run the "node" binary; got "${binary}"`);
  for (const arg of args) {
    const leaf = arg.split(/[\\/]/).pop()?.replace(/\.(exe|cmd|bat|ps1)$/i, '').toLowerCase() ?? '';
    if (FORBIDDEN_BINARIES.has(leaf)) throw new Error(`testCommand argument "${arg}" invokes a forbidden binary`);
    if (/[|&;`$><\n\r]/.test(arg)) throw new Error(`testCommand argument "${arg}" contains shell metacharacters`);
  }
}

export function loadRepo(dir: string): CodingRepo {
  const metaPath = join(dir, 'meta.json');
  const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as Partial<CodingRepo>;
  const str = (value: unknown, field: string): string => {
    if (typeof value !== 'string' || !value.trim()) throw new Error(`${metaPath}: "${field}" must be a non-empty string`);
    return value.trim();
  };
  assertSafeCommand(meta.testCommand);
  if (!Array.isArray(meta.timeline) || meta.timeline.length === 0 || meta.timeline.some((v) => typeof v !== 'string' || !v.trim())) {
    throw new Error(`${metaPath}: "timeline" must be a non-empty array of version strings`);
  }
  if (!Array.isArray(meta.approaches) || meta.approaches.length === 0) throw new Error(`${metaPath}: "approaches" must not be empty`);
  const approaches: CodingApproach[] = meta.approaches.map((raw) => {
    const id = str(raw?.id, 'approaches[].id');
    if (!existsSync(join(dir, 'approaches', id))) throw new Error(`${metaPath}: no directory for approach "${id}"`);
    return { id, label: str(raw?.label, `approaches.${id}.label`), plausibility: typeof raw?.plausibility === 'number' ? raw.plausibility : 99 };
  });
  if (new Set(approaches.map((a) => a.id)).size !== approaches.length) throw new Error(`${metaPath}: duplicate approach ids`);
  for (const version of meta.timeline as string[]) {
    if (!existsSync(join(dir, 'versions', version))) throw new Error(`${metaPath}: no checkout for version "${version}"`);
  }
  return {
    id: str(meta.id, 'id'),
    title: str(meta.title, 'title'),
    signature: str(meta.signature, 'signature'),
    symptom: str(meta.symptom, 'symptom'),
    timeline: (meta.timeline as string[]).map((v) => v.trim()),
    testCommand: meta.testCommand as string[],
    approaches,
  };
}

export function loadRepos(root: string = defaultReposRoot): { repo: CodingRepo; dir: string }[] {
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map((name) => {
      const dir = join(root, name);
      return { repo: loadRepo(dir), dir };
    });
}

// ── The sandbox: copy, patch, run ───────────────────────────────────────────

function listFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) listFiles(path, out);
    else out.push(path);
  }
  return out;
}

export interface Sandbox {
  dir: string;
  cleanup: () => void;
}

/**
 * Copy one version's checkout into a throwaway directory. The copy is always
 * made outside the repository, and a repository that happens to sit under the
 * temp directory is refused outright.
 */
export function allocateSandbox(repoDir: string, version: string, root: string = repoRoot): Sandbox {
  const source = join(repoDir, 'versions', version);
  if (!existsSync(source)) throw new Error(`unknown version "${version}"`);
  const base = mkdtempSync(join(tmpdir(), 'relapse-coding-'));
  if (resolve(base).startsWith(resolve(root) + sep)) {
    rmSync(base, { recursive: true, force: true });
    throw new Error('refusing to run a coding task inside the repository');
  }
  const dir = join(base, 'work');
  cpSync(source, dir, { recursive: true });
  return { dir, cleanup: () => rmSync(base, { recursive: true, force: true }) };
}

/**
 * Overlay one candidate patch. An approach may only overwrite files that exist
 * in the checkout: it can never introduce a new file, so a fixture cannot smuggle
 * in an executable that was not reviewed.
 */
export function applyApproach(repoDir: string, approachId: string, work: string): string[] {
  const source = join(repoDir, 'approaches', approachId);
  if (!existsSync(source)) throw new Error(`unknown approach "${approachId}"`);
  const touched: string[] = [];
  for (const file of listFiles(source)) {
    const rel = relative(source, file);
    const target = join(work, rel);
    if (!existsSync(target)) throw new Error(`approach "${approachId}" would create ${rel}; approaches may only overwrite existing files`);
    cpSync(file, target);
    touched.push(rel.split(sep).join('/'));
  }
  if (touched.length === 0) throw new Error(`approach "${approachId}" contains no files`);
  return touched;
}

export interface TestResult {
  exitCode: number | null;
  output: string;
  timedOut: boolean;
  ms: number;
}

/** Run the project's own test command. No shell, no network tooling, hard timeout. */
export function runTests(argv: string[], cwd: string, timeoutMs: number = DEFAULT_TIMEOUT_MS): Promise<TestResult> {
  assertSafeCommand(argv);
  const [binary, ...args] = argv;
  const started = Date.now();
  return new Promise<TestResult>((resolveRun) => {
    const child = spawn(binary as string, args, {
      cwd,
      shell: false,
      windowsHide: true,
      env: {
        PATH: process.env.PATH ?? '',
        NODE_ENV: 'test',
        NO_COLOR: '1',
        CI: '1',
        HOME: cwd,
        TEMP: tmpdir(),
        TMP: tmpdir(),
      },
    });
    let output = '';
    let timedOut = false;
    let settled = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    const append = (chunk: Buffer): void => {
      if (output.length < MAX_OUTPUT * 2) output += chunk.toString('utf8');
    };
    child.stdout?.on('data', append);
    child.stderr?.on('data', append);
    const finish = (exitCode: number | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolveRun({ exitCode, output: output.slice(-MAX_OUTPUT), timedOut, ms: Date.now() - started });
    };
    child.on('error', () => finish(null));
    child.on('close', (code) => finish(code));
  });
}

// ── The proposer: who chooses the next patch ────────────────────────────────

export interface ProposerInput {
  repo: CodingRepo;
  version: string;
  /** Candidate patches not yet tried in this episode, in proposal order. */
  remaining: CodingApproach[];
  tried: { approach: string; passed: boolean }[];
  lastOutput: string;
  attempt: number;
}

export interface Proposal {
  approach: string;
  reason: string;
  tokens: number;
  source: 'model' | 'heuristic';
}

export type Proposer = (input: ProposerInput) => Promise<Proposal>;

/**
 * The deterministic baseline: pick the most plausible patch still untried. It
 * reads the failing tests but has no memory of anything that happened before
 * this episode, which is exactly how a stateless agent behaves.
 */
export const heuristicProposer: Proposer = async ({ repo, version, remaining }) => {
  const next = remaining[0];
  if (!next) throw new Error('no candidate patches remain');
  return {
    approach: next.id,
    reason: `No memory of "${repo.signature}" on ${version}: proposing the most plausible change (${next.label}).`,
    tokens: 0,
    source: 'heuristic',
  };
};

function buildProposerPrompt(input: ProposerInput): string {
  const { repo, version, remaining, tried, lastOutput } = input;
  return [
    'You are a coding agent. A project in your working directory has failing tests.',
    'Choose exactly one candidate patch to try next.',
    '',
    `Project: ${repo.id} — ${repo.title}`,
    `Version: ${version}`,
    `Symptom: ${repo.symptom}`,
    '',
    'Tail of the last failing test run:',
    lastOutput.trim() ? lastOutput.trim().split('\n').slice(-25).join('\n') : '(no run yet in this episode)',
    '',
    'Already tried in this episode:',
    tried.length ? tried.map((t) => `- ${t.approach}: ${t.passed ? 'passed' : 'failed'}`).join('\n') : '(nothing yet)',
    '',
    'Candidate patches (id: what it changes):',
    ...remaining.map((a) => `- ${a.id}: ${a.label}`),
    '',
    'Return strict JSON: {"approach":"<one of the candidate ids>","reason":"<one sentence>"}.',
  ].join('\n');
}

/** The model-backed proposer, falling back to the deterministic one when there is no model. */
export function modelProposer(): Proposer {
  return async (input) => {
    const response = await chatJson(buildProposerPrompt(input));
    if (!response) return heuristicProposer(input);
    try {
      const parsed = JSON.parse(response.raw) as { approach?: unknown; reason?: unknown };
      const chosen = input.remaining.find((a) => a.id === parsed.approach);
      if (chosen) {
        return {
          approach: chosen.id,
          reason: typeof parsed.reason === 'string' && parsed.reason.trim() ? parsed.reason.trim() : 'Selected by the language model.',
          tokens: response.tokens,
          source: 'model',
        };
      }
    } catch {
      /* a malformed reply is a model failure, not a reason to stop: fall back below */
    }
    const fallback = await heuristicProposer(input);
    return { ...fallback, tokens: response.tokens };
  };
}

/** The proposer this process should use: the model when one is configured, otherwise the baseline. */
export function defaultProposer(): Proposer {
  return modelProposer();
}

// ── The episode: one problem, on one version, in one agent session ──────────

export interface EpisodeDeps {
  agent: Relapse;
  proposer: Proposer;
  mode: 'naive' | 'guard';
  timeoutMs?: number;
  maxAttempts?: number;
  /** Patches that already failed for this repo **on this version** in an earlier episode. */
  priorFailures?: Set<string>;
  /** Patches memory knows only ever worked on a different version of this repo. */
  obsolete?: Set<string>;
  onEvent?: (event: CodingEvent) => void;
}

const byPlausibility = (a: CodingApproach, b: CodingApproach): number => a.plausibility - b.plausibility || a.id.localeCompare(b.id);

export async function runEpisode(deps: EpisodeDeps, repo: CodingRepo, repoDir: string, version: string, episode: number): Promise<CodingEpisode> {
  const started = Date.now();
  const remaining = [...repo.approaches].sort(byPlausibility);
  const tried: { approach: string; passed: boolean }[] = [];
  const list: CodingAttempt[] = [];
  const maxAttempts = deps.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const priorFailures = deps.priorFailures ?? new Set<string>();
  const obsolete = deps.obsolete ?? new Set<string>();
  let tokens = 0;
  let lastOutput = '';
  let blockedByMemory = 0;
  let staleSkipped = 0;
  let repeatedFailedPatches = 0;
  let obsoleteFixApplied = 0;
  let green = false;

  deps.onEvent?.({ type: 'repo', repo: repo.id, title: repo.title, episode, version });

  while (remaining.length > 0 && list.length < maxAttempts && !green) {
    const proposal = await deps.proposer({ repo, version, remaining, tried, lastOutput, attempt: list.length + 1 });
    const index = remaining.findIndex((a) => a.id === proposal.approach);
    if (index < 0) throw new Error(`proposer chose "${proposal.approach}", which is not a candidate`);
    const candidate = remaining.splice(index, 1)[0] as CodingApproach;
    tokens += proposal.tokens;

    const attempt: CodingAttempt = {
      n: list.length + 1,
      approach: candidate.id,
      label: candidate.label,
      verdict: 'none',
      applied: false,
      passed: false,
      exitCode: null,
      timedOut: false,
      ms: 0,
      output: '',
      decision: proposal.reason,
    };

    // ── Memory gate: the only difference between the two arms of the demo. ──
    if (deps.mode === 'guard') {
      const verdict = await deps.agent.guard({ domain: 'coding', subject: repo.id, context: { version, signature: repo.signature }, proposedAction: candidate.id });
      attempt.verdict = verdict.verdict;
      if (verdict.verdict === 'block') {
        blockedByMemory += 1;
        attempt.output = verdict.reason;
        list.push(attempt);
        deps.onEvent?.({ type: 'attempt', repo: repo.id, episode, version, attempt });
        tried.push({ approach: candidate.id, passed: false });
        continue;
      }
      if (verdict.verdict === 'stale') {
        staleSkipped += 1;
        attempt.output = verdict.reason;
        list.push(attempt);
        deps.onEvent?.({ type: 'attempt', repo: repo.id, episode, version, attempt });
        tried.push({ approach: candidate.id, passed: false });
        continue;
      }
      if (verdict.verdict === 'escalate') {
        attempt.output = verdict.reason;
        list.push(attempt);
        deps.onEvent?.({ type: 'attempt', repo: repo.id, episode, version, attempt });
        break;
      }
    }

    // ── Apply the patch in a throwaway copy and run the project's tests. ────
    if (priorFailures.has(`${version}|${candidate.id}`)) repeatedFailedPatches += 1;
    if (obsolete.has(candidate.id)) obsoleteFixApplied += 1;

    const sandbox = allocateSandbox(repoDir, version);
    try {
      applyApproach(repoDir, candidate.id, sandbox.dir);
      const result = await runTests(repo.testCommand, sandbox.dir, deps.timeoutMs);
      attempt.applied = true;
      attempt.passed = result.exitCode === 0;
      attempt.exitCode = result.exitCode;
      attempt.timedOut = result.timedOut;
      attempt.ms = result.ms;
      attempt.output = result.output;
      lastOutput = result.output;
      green = attempt.passed;
    } finally {
      sandbox.cleanup();
    }

    list.push(attempt);
    deps.onEvent?.({ type: 'attempt', repo: repo.id, episode, version, attempt });
    tried.push({ approach: candidate.id, passed: attempt.passed });

    if (deps.mode === 'guard') {
      await deps.agent.recordAction({
        domain: 'coding',
        subject: repo.id,
        context: { version, signature: repo.signature },
        action: candidate.id,
        outcome: attempt.passed ? 'worked' : 'failed',
      });
    }
  }

  const episodeResult: CodingEpisode = {
    repo: repo.id,
    title: repo.title,
    version,
    episode,
    green,
    attempts: list.length,
    testRuns: list.filter((a) => a.applied).length,
    blockedByMemory,
    staleSkipped,
    repeatedFailedPatches,
    obsoleteFixApplied,
    tokens,
    wallMs: Date.now() - started,
    list,
  };
  deps.onEvent?.({ type: 'episode', episode: episodeResult });
  return episodeResult;
}

// ── The comparison: stateless vs guarded, over the same fixtures ────────────

export interface DemoDeps {
  /** A guard-enabled agent (memory + ledger) for the guarded arm. */
  agent: Relapse;
  repos?: { repo: CodingRepo; dir: string }[];
  timeoutMs?: number;
  maxAttempts?: number;
  /** How many times each repository's timeline is replayed. Two models a problem that recurs. */
  sessions?: number;
  proposer?: Proposer;
  onEvent?: (event: CodingEvent) => void;
}

const emptyTotals = (): CodingTotals => ({
  episodes: 0,
  green: 0,
  attempts: 0,
  testRuns: 0,
  blockedByMemory: 0,
  staleSkipped: 0,
  repeatedFailedPatches: 0,
  obsoleteFixApplied: 0,
  tokens: 0,
  wallMs: 0,
});

function accumulate(totals: CodingTotals, episode: CodingEpisode): void {
  totals.episodes += 1;
  totals.green += episode.green ? 1 : 0;
  totals.attempts += episode.attempts;
  totals.testRuns += episode.testRuns;
  totals.blockedByMemory += episode.blockedByMemory;
  totals.staleSkipped += episode.staleSkipped;
  totals.repeatedFailedPatches += episode.repeatedFailedPatches;
  totals.obsoleteFixApplied += episode.obsoleteFixApplied;
  totals.tokens += episode.tokens;
  totals.wallMs += episode.wallMs;
}

async function runArm(deps: DemoDeps, mode: 'naive' | 'guard', repos: { repo: CodingRepo; dir: string }[]): Promise<CodingRun> {
  const proposer = deps.proposer ?? heuristicProposer;
  const sessions = deps.sessions ?? 2;
  deps.onEvent?.({
    type: 'mode',
    mode,
    label: mode === 'guard' ? 'Guarded agent — asks Relapse before every patch' : 'Stateless agent — no memory between sessions',
  });
  const episodes: CodingEpisode[] = [];
  const totals = emptyTotals();

  for (const { repo, dir } of repos) {
    // Bookkeeping for what the agent *should* have known. In the guarded arm this
    // mirrors the guard's memory; in the stateless arm it is only our yardstick,
    // because that arm has no memory to consult.
    const priorFailures = new Set<string>();
    const provenByVersion = new Map<string, Set<string>>();
    let episodeNumber = 0;
    for (let session = 0; session < sessions; session += 1) {
      for (const version of repo.timeline) {
        episodeNumber += 1;
        const obsolete = new Set<string>();
        for (const [provenVersion, actions] of provenByVersion) {
          if (provenVersion === version) continue;
          for (const action of actions) obsolete.add(action);
        }
        const episode = await runEpisode(
          { agent: deps.agent, proposer, mode, timeoutMs: deps.timeoutMs, maxAttempts: deps.maxAttempts, priorFailures, obsolete, onEvent: deps.onEvent },
          repo,
          dir,
          version,
          episodeNumber,
        );
        episodes.push(episode);
        accumulate(totals, episode);
        for (const attempt of episode.list) if (attempt.applied && !attempt.passed) priorFailures.add(`${version}|${attempt.approach}`);
        const proven = provenByVersion.get(version) ?? new Set<string>();
        for (const attempt of episode.list) if (attempt.applied && attempt.passed) proven.add(attempt.approach);
        provenByVersion.set(version, proven);
      }
    }
  }

  deps.onEvent?.({ type: 'totals', mode, totals });
  return { mode, episodes, totals };
}

/**
 * Run every fixture twice: once stateless, once guarded. The two arms never
 * share memory, so the guarded arm's advantage is internal to the guard rather
 * than a side effect of run order.
 */
export async function runCodingDemo(deps: DemoDeps): Promise<CodingDemo> {
  const repos = deps.repos ?? loadRepos();
  if (repos.length === 0) throw new Error('no coding fixtures found');
  const proposer = deps.proposer ?? defaultProposer();

  const naive = await runArm({ ...deps, proposer }, 'naive', repos);
  const guard = await runArm({ ...deps, proposer }, 'guard', repos);

  const demo: CodingDemo = {
    generatedAt: new Date().toISOString(),
    backend: memoryMode(),
    // Report what actually proposed the patches, not what we hoped would.
    proposer: config.llmOnline ? 'model' : 'heuristic',
    model: config.llmOnline ? config.llm.model : 'offline-heuristic',
    repos: repos.map((r) => r.repo.id),
    runs: [naive, guard],
  };
  deps.onEvent?.({ type: 'done', demo });
  return demo;
}

const pct = (part: number, whole: number): string => (whole === 0 ? '—' : `${Math.round((part / whole) * 100)}%`);
const secs = (ms: number): string => `${(ms / 1000).toFixed(1)}s`;

/** Render a recorded demo as the markdown report. Every number comes from the run. */
export function renderCodingMarkdown(demo: CodingDemo): string {
  const [naive, guard] = demo.runs;
  const lines: string[] = [];
  lines.push('# Coding-agent demo — stateless vs guarded');
  lines.push('');
  lines.push(`Generated: ${demo.generatedAt}`);
  lines.push(`Memory backend: **${demo.backend}** · patch proposer: **${demo.proposer}** (${demo.model})`);
  lines.push(`Repositories: ${demo.repos.map((r) => `\`${r}\``).join(', ')}`);
  lines.push('');
  if (demo.proposer === 'heuristic') {
    lines.push('> **OFFLINE RUN.** No model key was configured, so the proposer is the deterministic');
    lines.push('> heuristic (it picks the most plausible untried patch) and token counts read zero.');
    lines.push('> The patches, the test commands and the guard are real: every pass/fail below is the');
    lines.push('> exit code of `node --test` in a throwaway copy of the project. Re-run with');
    lines.push('> `LLM_API_KEY` set for model-proposed patches and real token counts.');
    lines.push('');
  }
  lines.push('Each repository is replayed twice by each arm — episode 1 is the problem appearing,');
  lines.push('episode 2 the same problem in a later session — except `stale-cache-key`, which');
  lines.push('recurs across a version bump and is replayed four times. Both arms share the same');
  lines.push('proposal order and the same within-episode scratchpad; only the guarded arm has');
  lines.push('memory between episodes.');
  lines.push('');
  if (naive && guard) {
    lines.push('| Arm | Episodes | Solved | Patches applied (test runs) | Proposals considered | Blocked by memory | Stale fixes skipped | Repeated failed patches | Obsolete fix applied | Tokens | Wall time |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    const row = (label: string, run: CodingRun): string =>
      `| ${label} | ${run.totals.episodes} | ${run.totals.green}/${run.totals.episodes} | ${run.totals.testRuns} | ${run.totals.attempts} | ${run.totals.blockedByMemory} | ${run.totals.staleSkipped} | ${run.totals.repeatedFailedPatches} | ${run.totals.obsoleteFixApplied} | ${run.totals.tokens} | ${secs(run.totals.wallMs)} |`;
    lines.push(row('Stateless (no memory)', naive));
    lines.push(row('Guarded (Relapse)', guard));
    lines.push('');
    lines.push('Episode 2 only — the recurring problem, where memory can matter:');
    lines.push('');
    lines.push('| Arm | Patches applied (test runs) | Proposals considered | Repeated failed patches | Obsolete fix applied | Solved |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const run of [naive, guard]) {
      const second = run.episodes.filter((e) => e.episode > 1);
      const sum = (pick: (e: CodingEpisode) => number): number => second.reduce((total, e) => total + pick(e), 0);
      const label = run.mode === 'guard' ? 'Guarded (Relapse)' : 'Stateless (no memory)';
      lines.push(`| ${label} | ${sum((e) => e.testRuns)} | ${sum((e) => e.attempts)} | ${sum((e) => e.repeatedFailedPatches)} | ${sum((e) => e.obsoleteFixApplied)} | ${sum((e) => (e.green ? 1 : 0))}/${second.length} |`);
    }
    lines.push('');
    lines.push('Per repository and episode:');
    lines.push('');
    lines.push('| Repository | Version | Episode | Stateless proposals | Guarded proposals | Stateless repeated | Guarded repeated | Guarded blocked | Guarded stale skipped |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    const repos = [...new Set([...naive.episodes, ...guard.episodes].map((e) => e.repo))];
    for (const repo of repos) {
      const versions = [...new Set([...naive.episodes, ...guard.episodes].filter((e) => e.repo === repo).map((e) => `${e.version}#${e.episode}`))];
      for (const key of versions) {
        const [version, episode] = key.split('#') as [string, string];
        const find = (run: CodingRun): CodingEpisode | undefined => run.episodes.find((e) => e.repo === repo && e.version === version && String(e.episode) === episode);
        const n = find(naive);
        const g = find(guard);
        lines.push(`| ${repo} | ${version} | ${episode} | ${n?.attempts ?? '—'} | ${g?.attempts ?? '—'} | ${n?.repeatedFailedPatches ?? '—'} | ${g?.repeatedFailedPatches ?? '—'} | ${g?.blockedByMemory ?? '—'} | ${g?.staleSkipped ?? '—'} |`);
      }
    }
    lines.push('');
    lines.push('## What this measures, and what it does not');
    lines.push('');
    lines.push(`- The guarded arm needed ${pct(guard.totals.attempts, naive.totals.attempts)} of the stateless arm's attempts and ${pct(guard.totals.repeatedFailedPatches, Math.max(naive.totals.repeatedFailedPatches, 1))} of its repeated failed patches, across ${demo.repos.length} fixture repositories.`);
    lines.push('- "Repeated failed patch" counts a patch that this repo had already failed on in an earlier episode. The stateless arm has no way to know; the guarded arm blocks it before a single test runs.');
    lines.push('- "Obsolete fix applied" counts a patch memory knew had only ever worked on a different version of the same repository. This is the version-scoped part of the claim.');
    lines.push('- The fixtures are synthetic and small on purpose. They are a controlled measurement of loop behaviour, not a claim about real repositories.');
    lines.push('- Remediation here is a patch in a temp directory; nothing touches the host repository, the network or any real system.');
    lines.push('');
  }
  return `${lines.join('\n')}\n`;
}

// ── Recordings: the artefact the console replays when there is no model ─────

export function recordingPath(date: string = new Date().toISOString().slice(0, 10)): string {
  return join(defaultRecordingsDir, `coding-agent-${date}.json`);
}

/** The newest recorded run, or null when none has been produced yet. */
export function loadRecording(dir: string = defaultRecordingsDir): { path: string; demo: CodingDemo } | null {
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir)
    .filter((name) => /^coding-agent-\d{4}-\d{2}-\d{2}\.json$/.test(name))
    .sort();
  const newest = files[files.length - 1];
  if (!newest) return null;
  const path = join(dir, newest);
  return { path, demo: JSON.parse(readFileSync(path, 'utf8')) as CodingDemo };
}
