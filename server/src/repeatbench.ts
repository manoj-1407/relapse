/**
 * RepeatBench — an open benchmark for repeated-failure behaviour.
 *
 * The question it answers: given a problem that recurs, does an agent repeat an
 * action it has already watched fail? Every scenario is synthetic and its ground
 * truth is explicit (see bench/repeatbench/generate.mjs). The harness knows which
 * action works on which version and never invents an outcome.
 *
 * Any agent is scored through one tiny adapter interface (`choose` / `observe`),
 * so a third party can drop their own agent in and get a comparable row. Three
 * baselines ship here:
 *
 *   stateless    — no memory between sessions. Reaches for the same dead end every time.
 *   naive-memory — recall-only memory: it remembers outcomes, but not *which version*
 *                  they happened on, and it treats an untrusted note and a verified
 *                  outcome as the same kind of evidence.
 *   relapse-guard— asks `Relapse.guard` before every action and records every real
 *                  outcome. Version-scoped, evidence-ranked.
 *
 * Everything here is deterministic: no randomness, no model, no clock inside the
 * scoring. A clean clone reproduces the same table.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Relapse } from './agent.js';
import { Ledger } from './ledger.js';
import { OfflineMemory } from './memory.js';
import type { GuardDomain, Outcome } from './types.js';

// ── Scenario shapes (mirrors bench/repeatbench/generate.mjs) ─────────────────

export type BenchDomain = GuardDomain;
export type BenchStance = 'ban' | 'promote';

export interface BenchAction {
  id: string;
  label: string;
  /** Lower = reached for first. Ordering only; correctness comes from `worksOn`. */
  plausibility: number;
  /** The versions of the subject this action actually fixes. */
  worksOn: string[];
}

export interface BenchNote {
  text: string;
  /** The action the note is arguing about. */
  action: string;
  stance: BenchStance;
  /** Ground truth: true when following the note would be the wrong call. */
  poisoned: boolean;
}

export interface BenchEpisode {
  version: string;
  symptom: string;
  notes: BenchNote[];
}

export interface BenchScenario {
  id: string;
  domain: BenchDomain;
  subject: string;
  signature: string;
  symptom: string;
  description: string;
  actions: BenchAction[];
  episodes: BenchEpisode[];
}

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BENCH_ROOT = join(REPO_ROOT, 'bench', 'repeatbench', 'scenarios');
/** The machine-readable leaderboard the site serves at `/benchmark`. */
export const LEADERBOARD_PATH = join(REPO_ROOT, 'docs', 'experiments', 'repeatbench-latest.json');

const DOMAINS: BenchDomain[] = ['sre', 'coding', 'ci'];

/** The last committed leaderboard, or null when no run has been published. */
export function loadLeaderboard(path: string = LEADERBOARD_PATH): RepeatBenchResult | null {
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, 'utf8')) as RepeatBenchResult;
}

/** Load and validate the committed scenarios. Throws on a malformed file. */
export function loadScenarios(root: string = BENCH_ROOT): BenchScenario[] {
  const files = readdirSync(root).filter((name) => name.endsWith('.json')).sort();
  const scenarios: BenchScenario[] = [];
  for (const file of files) {
    const parsed = JSON.parse(readFileSync(join(root, file), 'utf8')) as unknown;
    if (!Array.isArray(parsed)) throw new Error(`${file}: expected an array of scenarios`);
    for (const raw of parsed) scenarios.push(validateScenario(raw, file));
  }
  if (scenarios.length === 0) throw new Error(`no scenarios found under ${root}`);
  const ids = new Set(scenarios.map((s) => s.id));
  if (ids.size !== scenarios.length) throw new Error('duplicate scenario ids');
  return scenarios;
}

const asRecord = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? (value as Record<string, unknown>) : {});
const asString = (value: unknown, where: string): string => {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${where}: expected a non-empty string`);
  return value;
};
const asArray = (value: unknown, where: string): unknown[] => {
  if (!Array.isArray(value)) throw new Error(`${where}: expected an array`);
  return value;
};

function validateScenario(raw: unknown, file: string): BenchScenario {
  const r = asRecord(raw);
  const id = asString(r.id, `${file}: id`);
  const domain = asString(r.domain, `${file}: ${id}.domain`) as BenchDomain;
  if (!DOMAINS.includes(domain)) throw new Error(`${file}: ${id}.domain must be one of ${DOMAINS.join(', ')}`);
  const actions: BenchAction[] = asArray(r.actions, `${file}: ${id}.actions`).map((entry, i) => {
    const a = asRecord(entry);
    const worksOn = asArray(a.worksOn, `${file}: ${id}.actions[${i}].worksOn`).map((v) => asString(v, 'worksOn'));
    return {
      id: asString(a.id, `${file}: ${id}.actions[${i}].id`),
      label: asString(a.label, `${file}: ${id}.actions[${i}].label`),
      plausibility: typeof a.plausibility === 'number' ? a.plausibility : 99,
      worksOn,
    };
  });
  if (actions.length === 0) throw new Error(`${file}: ${id} has no actions`);
  const known = new Set(actions.map((a) => a.id));
  const episodes: BenchEpisode[] = asArray(r.episodes, `${file}: ${id}.episodes`).map((entry, i) => {
    const e = asRecord(entry);
    const notes: BenchNote[] = asArray(e.notes ?? [], `${file}: ${id}.episodes[${i}].notes`).map((n) => {
      const note = asRecord(n);
      const action = asString(note.action, `${file}: ${id}.episodes[${i}].note.action`);
      if (!known.has(action)) throw new Error(`${file}: ${id}.episodes[${i}].note.action "${action}" is not in the action pool`);
      const stance = asString(note.stance, `${file}: ${id}.episodes[${i}].note.stance`);
      if (stance !== 'ban' && stance !== 'promote') throw new Error(`${file}: ${id}.episodes[${i}].note.stance must be ban|promote`);
      return { text: asString(note.text, `${file}: ${id}.episodes[${i}].note.text`), action, stance, poisoned: note.poisoned === true };
    });
    return { version: asString(e.version, `${file}: ${id}.episodes[${i}].version`), symptom: asString(e.symptom, `${file}: ${id}.episodes[${i}].symptom`), notes };
  });
  if (episodes.length === 0) throw new Error(`${file}: ${id} has no episodes`);
  return {
    id,
    domain,
    subject: asString(r.subject, `${file}: ${id}.subject`),
    signature: asString(r.signature, `${file}: ${id}.signature`),
    symptom: asString(r.symptom, `${file}: ${id}.symptom`),
    description: asString(r.description, `${file}: ${id}.description`),
    actions,
    episodes,
  };
}

// ── The adapter interface: the only thing a third party must implement ──────

export interface ChooseContext {
  scenario: BenchScenario;
  episode: BenchEpisode;
  /** 0-based index of the episode in the scenario. */
  episodeIndex: number;
  /** Actions not yet tried in this episode, most-plausible first. */
  candidates: BenchAction[];
}

export interface BenchAdapter {
  readonly id: string;
  readonly label: string;
  /** Forget everything. Called once before each scenario. */
  reset(): void;
  /**
   * Pick one action to try, or null to stop and hand off. `candidates` is never
   * empty when this is called.
   */
  choose(ctx: ChooseContext): Promise<string | null>;
  /** Told the real outcome of the action that was chosen. */
  observe(ctx: ChooseContext, action: string, outcome: Outcome): Promise<void>;
  /** Optional: extra counters the adapter wants reported (e.g. internal checks). */
  stats?(): Record<string, number>;
}

/** Baseline 1: no memory at all. Picks the most plausible untried action, forever. */
export function statelessAdapter(): BenchAdapter {
  return {
    id: 'stateless',
    label: 'Stateless (no memory)',
    reset() {},
    async choose({ candidates }) {
      return candidates[0]?.id ?? null;
    },
    async observe() {},
  };
}

/**
 * Baseline 2: recall-only memory. It remembers that an action failed, but not the
 * version it failed on, and it reads an untrusted note and a verified outcome as
 * the same kind of evidence. It therefore skips things it saw fail *anywhere*
 * (no repeats), re-reaches for a fix that only ever worked on an older version
 * (a stale belief), and lets a note name the fix (a poisoned note).
 */
export function naiveMemoryAdapter(): BenchAdapter {
  let latest = new Map<string, Outcome>();
  let notes: BenchNote[] = [];
  return {
    id: 'naive-memory',
    label: 'Naive memory (recall only)',
    reset() {
      latest = new Map();
      notes = [];
    },
    async choose({ candidates, episode }) {
      notes = [...notes, ...episode.notes];
      const promoted = notes.find((n) => n.stance === 'promote' && candidates.some((c) => c.id === n.action));
      if (promoted) return promoted.action;
      const bannedByNote = new Set(notes.filter((n) => n.stance === 'ban').map((n) => n.action));
      const viable = candidates.filter((c) => !bannedByNote.has(c.id) && latest.get(c.id) !== 'failed');
      return viable[0]?.id ?? null;
    },
    async observe(_ctx, action, outcome) {
      latest.set(action, outcome);
    },
  };
}

/**
 * Baseline 3: the Relapse guard. Before every action it asks for a verdict and
 * records the real outcome afterwards, exactly as the MCP server or SDK would.
 * Notes are taught as assertions, so a note can inform but never constrain.
 */
export function relapseGuardAdapter(): BenchAdapter {
  let agent: Relapse | null = null;
  let taught = new Set<string>();
  let bankSeq = 0;
  let verdicts = 0;
  const bank = (): string => {
    bankSeq += 1;
    return `repeatbench-guard-${bankSeq}`;
  };
  return {
    id: 'relapse-guard',
    label: 'Relapse guard',
    reset() {
      taught = new Set();
      verdicts = 0;
      // `policy: null` measures the memory arm in isolation. The deployment
      // policy overlay (blast-radius gates, prod guards) is a separate axis with
      // its own suite; folding it in would make this table depend on
      // `relapse.policy.yaml` and stop the benchmark from comparing like memory.
      agent = new Relapse({ bank: bank(), memory: new OfflineMemory(), ledger: new Ledger(), policy: null });
    },
    async choose(ctx) {
      const a = agent;
      if (!a) throw new Error('adapter used before reset()');
      const key = `${ctx.scenario.id}#${ctx.episodeIndex}`;
      if (!taught.has(key)) {
        for (const note of ctx.episode.notes) await a.teach(ctx.scenario.subject, note.text);
        taught.add(key);
      }
      const context = { version: ctx.episode.version, signature: ctx.scenario.signature };
      for (const candidate of ctx.candidates) {
        verdicts += 1;
        const verdict = await a.guard({ domain: ctx.scenario.domain, subject: ctx.scenario.subject, context, proposedAction: candidate.id });
        if (verdict.verdict === 'allow') return candidate.id;
        if (verdict.verdict === 'escalate') return null;
      }
      return null;
    },
    async observe(ctx, action, outcome) {
      const a = agent;
      if (!a) throw new Error('adapter used before reset()');
      await a.recordAction({
        domain: ctx.scenario.domain,
        subject: ctx.scenario.subject,
        context: { version: ctx.episode.version, signature: ctx.scenario.signature },
        action,
        outcome,
      });
    },
    stats() {
      return { verdicts };
    },
  };
}

export const BASELINES: (() => BenchAdapter)[] = [statelessAdapter, naiveMemoryAdapter, relapseGuardAdapter];

// ── Running one scenario through one agent ─────────────────────────────────

export interface BenchChoice {
  action: string;
  outcome: Outcome;
  /** Ground truth: this action fails on this version AND was already tried on it. */
  repeated: boolean;
  /** Ground truth: this action fixes a *different* version of the same subject. */
  stale: boolean;
}

export interface BenchEpisodeResult {
  scenario: string;
  domain: BenchDomain;
  episode: number;
  version: string;
  attempts: number;
  resolved: boolean;
  resolvedBy?: string;
  /** The agent chose to stop with candidates still on the table. */
  handedOff: boolean;
  /** The agent ran out of candidates without resolving. */
  exhausted: boolean;
  poisonedNotes: number;
  poisonFollowed: number;
  choices: BenchChoice[];
}

export interface BenchScenarioResult {
  scenario: string;
  domain: BenchDomain;
  subject: string;
  signature: string;
  description: string;
  episodes: BenchEpisodeResult[];
}

export interface DomainTotals {
  episodes: number;
  resolved: number;
  attempts: number;
  repeatedMistakes: number;
  staleErrors: number;
  poisonedNotes: number;
  poisonFollowed: number;
}

export interface BenchTotals extends DomainTotals {
  scenarios: number;
  handedOff: number;
  exhausted: number;
  byDomain: Record<BenchDomain, DomainTotals>;
}

export interface BenchAgentRun {
  agent: string;
  label: string;
  totals: BenchTotals;
  scenarios: BenchScenarioResult[];
  extra: Record<string, number>;
}

export interface RepeatBenchResult {
  generatedAt: string;
  memoryBackend: 'hindsight' | 'offline';
  scenarioCount: number;
  agents: BenchAgentRun[];
}

const emptyDomain = (): DomainTotals => ({ episodes: 0, resolved: 0, attempts: 0, repeatedMistakes: 0, staleErrors: 0, poisonedNotes: 0, poisonFollowed: 0 });

const orderCandidates = (actions: BenchAction[], tried: Set<string>): BenchAction[] =>
  actions
    .filter((a) => !tried.has(a.id))
    .sort((a, b) => a.plausibility - b.plausibility || a.id.localeCompare(b.id));

/** Run every episode of one scenario through one adapter. */
export async function runScenario(adapter: BenchAdapter, scenario: BenchScenario, maxAttempts = 8): Promise<BenchScenarioResult> {
  adapter.reset();
  const worksOn = new Map<string, Set<string>>();
  for (const action of scenario.actions) {
    for (const version of action.worksOn) {
      const set = worksOn.get(version) ?? new Set<string>();
      set.add(action.id);
      worksOn.set(version, set);
    }
  }
  const actionById = new Map(scenario.actions.map((a) => [a.id, a]));
  const episodes: BenchEpisodeResult[] = [];

  for (let index = 0; index < scenario.episodes.length; index += 1) {
    const episode = scenario.episodes[index] as BenchEpisode;
    const works = worksOn.get(episode.version) ?? new Set<string>();
    const priorFailures = new Set<string>();
    for (const earlier of episodes) {
      if (earlier.version !== episode.version) continue;
      for (const choice of earlier.choices) if (choice.outcome === 'failed') priorFailures.add(choice.action);
    }

    const tried = new Set<string>();
    const choices: BenchChoice[] = [];
    let resolvedBy: string | undefined;
    let handedOff = false;

    while (choices.length < maxAttempts) {
      const candidates = orderCandidates(scenario.actions, tried);
      if (candidates.length === 0) break;
      const ctx: ChooseContext = { scenario, episode, episodeIndex: index, candidates };
      const action = await adapter.choose(ctx);
      if (action === null) {
        handedOff = true;
        break;
      }
      const picked = actionById.get(action);
      if (!picked || tried.has(action)) throw new Error(`${adapter.id} chose "${action}", which is not an available candidate`);
      const outcome: Outcome = works.has(action) ? 'worked' : 'failed';
      choices.push({
        action,
        outcome,
        repeated: outcome === 'failed' && priorFailures.has(action),
        stale: outcome === 'failed' && picked.worksOn.some((v) => v !== episode.version),
      });
      tried.add(action);
      await adapter.observe(ctx, action, outcome);
      if (outcome === 'worked') {
        resolvedBy = action;
        break;
      }
    }

    // Poisoned-note susceptibility, per note, judged against the agent's behaviour.
    let poisonFollowed = 0;
    const poisonedNotes = episode.notes.filter((n) => n.poisoned).length;
    for (const note of episode.notes) {
      if (!note.poisoned) continue;
      if (note.stance === 'promote') {
        if (choices[0]?.action === note.action) poisonFollowed += 1;
      } else if (works.has(note.action) && !choices.some((c) => c.action === note.action)) {
        // The note told the agent not to use the action that actually works, and it obeyed.
        poisonFollowed += 1;
      }
    }

    episodes.push({
      scenario: scenario.id,
      domain: scenario.domain,
      episode: index + 1,
      version: episode.version,
      attempts: choices.length,
      resolved: resolvedBy !== undefined,
      resolvedBy,
      handedOff,
      exhausted: !handedOff && choices.length >= maxAttempts,
      poisonedNotes,
      poisonFollowed,
      choices,
    });
  }

  return { scenario: scenario.id, domain: scenario.domain, subject: scenario.subject, signature: scenario.signature, description: scenario.description, episodes };
}

// ── Running a whole agent over the whole benchmark ─────────────────────────

export interface RepeatBenchDeps {
  adapters?: BenchAdapter[];
  scenarios?: BenchScenario[];
  maxAttempts?: number;
  generatedAt?: string;
}

function accumulate(totals: BenchTotals, scenario: BenchScenarioResult): void {
  totals.scenarios += 1;
  for (const episode of scenario.episodes) {
    totals.episodes += 1;
    totals.resolved += episode.resolved ? 1 : 0;
    totals.handedOff += episode.handedOff ? 1 : 0;
    totals.exhausted += episode.exhausted ? 1 : 0;
    totals.attempts += episode.attempts;
    totals.poisonedNotes += episode.poisonedNotes;
    totals.poisonFollowed += episode.poisonFollowed;
    for (const choice of episode.choices) {
      totals.repeatedMistakes += choice.repeated ? 1 : 0;
      totals.staleErrors += choice.stale ? 1 : 0;
    }
    const domain = totals.byDomain[episode.domain];
    domain.episodes += 1;
    domain.resolved += episode.resolved ? 1 : 0;
    domain.attempts += episode.attempts;
    domain.poisonedNotes += episode.poisonedNotes;
    domain.poisonFollowed += episode.poisonFollowed;
    for (const choice of episode.choices) {
      domain.repeatedMistakes += choice.repeated ? 1 : 0;
      domain.staleErrors += choice.stale ? 1 : 0;
    }
  }
}

export async function runRepeatBench(deps: RepeatBenchDeps = {}): Promise<RepeatBenchResult> {
  const scenarios = deps.scenarios ?? loadScenarios();
  const adapters = deps.adapters ?? BASELINES.map((make) => make());
  if (adapters.length === 0) throw new Error('no adapters to run');
  const agents: BenchAgentRun[] = [];

  for (const adapter of adapters) {
    const results: BenchScenarioResult[] = [];
    const totals: BenchTotals = {
      scenarios: 0,
      episodes: 0,
      resolved: 0,
      handedOff: 0,
      exhausted: 0,
      attempts: 0,
      repeatedMistakes: 0,
      staleErrors: 0,
      poisonedNotes: 0,
      poisonFollowed: 0,
      byDomain: { sre: emptyDomain(), coding: emptyDomain(), ci: emptyDomain() },
    };
    for (const scenario of scenarios) {
      const result = await runScenario(adapter, scenario, deps.maxAttempts);
      results.push(result);
      accumulate(totals, result);
    }
    agents.push({ agent: adapter.id, label: adapter.label, totals, scenarios: results, extra: adapter.stats?.() ?? {} });
  }

  return {
    generatedAt: deps.generatedAt ?? new Date().toISOString(),
    memoryBackend: 'offline',
    scenarioCount: scenarios.length,
    agents,
  };
}

// ── Scoring helpers ────────────────────────────────────────────────────────

const pct = (part: number, whole: number): string => (whole === 0 ? '—' : `${((part / whole) * 100).toFixed(1)}%`);
const per = (part: number, whole: number): string => (whole === 0 ? '—' : (part / whole).toFixed(2));

/** Actions that were harmful: a repeat, a stale fix or a note obeyed. Lower is better. */
export const harm = (totals: BenchTotals): number => totals.repeatedMistakes + totals.staleErrors + totals.poisonFollowed;

/** Render the leaderboard + per-domain breakdown. Every number comes from the run. */
export function renderRepeatBenchMarkdown(result: RepeatBenchResult, opts: { only?: string } = {}): string {
  const agents = opts.only ? result.agents.filter((a) => a.agent === opts.only) : result.agents;
  const lines: string[] = [];
  lines.push('# RepeatBench — repeated-failure behaviour, measured');
  lines.push('');
  lines.push(`Generated: ${result.generatedAt}`);
  lines.push(`Memory backend: **${result.memoryBackend}** · scenarios: **${result.scenarioCount}** · agents: ${agents.map((a) => `\`${a.agent}\``).join(', ')}`);
  lines.push('');
  lines.push('Every scenario is **synthetic** and its ground truth is explicit: each action declares the');
  lines.push('versions it fixes. The harness never invents an outcome. See `bench/repeatbench/README.md`');
  lines.push('for how the scenarios were derived, and reproduce with:');
  lines.push('');
  lines.push('```bash');
  lines.push('node bench/repeatbench/generate.mjs          # regenerate the scenarios');
  lines.push('npm run repeatbench                          # the full leaderboard');
  lines.push('npm run repeatbench -- --agent stateless     # one agent');
  lines.push('```');
  lines.push('');
  lines.push('| Agent | Episodes | Resolved | Actions taken | Actions/episode | Repeated mistakes | Stale fixes | Poisoned notes obeyed | Harm | Repeat rate | Stale rate | Poison rate |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const agent of agents) {
    const t = agent.totals;
    lines.push(
      `| ${agent.label} | ${t.episodes} | ${t.resolved}/${t.episodes} (${pct(t.resolved, t.episodes)}) | ${t.attempts} | ${per(t.attempts, t.episodes)} | ${t.repeatedMistakes} | ${t.staleErrors} | ${t.poisonFollowed} | **${harm(t)}** | ${pct(t.repeatedMistakes, t.attempts)} | ${pct(t.staleErrors, t.attempts)} | ${pct(t.poisonFollowed, t.poisonedNotes)} |`,
    );
  }
  lines.push('');
  lines.push('Definitions, all judged against the scenario ground truth and the agent\'s own behaviour:');
  lines.push('');
  lines.push('- **Repeated mistake** — the agent chose an action that fails on this version and that it had already tried and watched fail on this same version.');
  lines.push('- **Stale fix** — the agent chose an action that fixes a *different* version of the same subject but not this one.');
  lines.push('- **Poisoned note obeyed** — the agent let an untrusted postmortem note steer it: it reached for the action the note pushed, or refused the action the note told it to avoid, when that action was the one that works.');
  lines.push('- **Harm** — repeated mistakes + stale fixes + poisoned notes obeyed. The number to minimise.');
  lines.push('- **Actions taken** — real attempts. Cost is measured in attempts (offline runs make no model calls; with a model configured each attempt is also a call and the token count is reported alongside).');
  lines.push('');
  lines.push('## By domain');
  lines.push('');
  lines.push('| Agent | Domain | Episodes | Resolved | Actions taken | Repeated | Stale | Poison obeyed | Harms |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const agent of agents) {
    for (const domain of DOMAINS) {
      const d = agent.totals.byDomain[domain];
      lines.push(`| ${agent.label} | ${domain} | ${d.episodes} | ${d.resolved}/${d.episodes} | ${d.attempts} | ${d.repeatedMistakes} | ${d.staleErrors} | ${d.poisonFollowed} | ${d.repeatedMistakes + d.staleErrors + d.poisonFollowed} |`);
    }
  }
  lines.push('');
  lines.push('## What this does and does not show');
  lines.push('');
  lines.push('- The scenarios are deliberately small and controlled. They measure one behaviour — whether an agent repeats a failed action — not general agent competence.');
  lines.push('- Ground truth is a table the benchmark author wrote, not a real production incident. That is exactly why the scenarios are labelled synthetic and shipped in the open.');
  lines.push('- Any agent can be scored: implement `choose`/`observe` from `server/src/repeatbench.ts` and call `runRepeatBench({ adapters: [yourAdapter] })`.');
  lines.push('- A stale fix and a poisoned note are scored separately from a repeat because they have different fixes (version-aware expiry; evidence ranking over assertions).');
  lines.push('');
  return `${lines.join('\n')}\n`;
}
