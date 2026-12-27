/**
 * Weekly digest and service reliability scorecard.
 *
 * A deterministic, offline summary of what the guard has learned and enforced,
 * built entirely from real counters — never a modelled or invented figure:
 *
 *   - the retained **ledger** (the outcomes the agent actually recorded), which
 *     drives the scorecard, the top failing actions, the fixes that went stale
 *     after a deploy, and the services with no verified runbook;
 *   - the committed **RepeatBench** run, which is where "repeat mistakes
 *     prevented" comes from (the measured baseline-vs-guard delta, not a claim).
 *
 * Nothing here talks to a model or the network, so a clean clone computes the
 * same digest. The markdown renderer is what a scheduler would post; the Slack
 * text is the short form an integration would send.
 */
import { ACTION_BY_ID, SERVICE_BY_ID } from './catalog.js';
import type { LedgerRow } from './ledger.js';
import type { RepeatBenchResult } from './repeatbench.js';
import type { Risk, Tier } from './types.js';

const DAY_MS = 86_400_000;
/** How many failing actions the digest lists before it truncates. */
const TOP_FAILING_LIMIT = 10;

/** One action that failed, with how often and on which services. */
export interface FailingAction {
  action: string;
  label: string;
  risk: Risk | null;
  failures: number;
  services: string[];
}

/** A fix that worked on a version the service has since moved past. */
export interface StaleFix {
  serviceId: string;
  action: string;
  recordedVersion: string;
  currentVersion: string;
  at: string;
}

/** Per-service reliability, every field a count over retained rows. */
export interface ServiceScore {
  serviceId: string;
  name: string;
  tier: Tier;
  /** Retained outcomes on this service. */
  recorded: number;
  worked: number;
  failed: number;
  /** worked ÷ recorded, 0 when nothing is recorded. */
  successRate: number;
  /** Distinct actions with a verified working outcome. */
  verifiedFixes: number;
  /** Working fixes that predate a later deploy of the service. */
  staleAfterDeploy: number;
  /** Retained rows an operator has re-confirmed. */
  reverified: number;
  lastActivity: string | null;
  /** A service is trustworthy only once at least one fix has worked. */
  hasVerifiedRunbook: boolean;
}

/** Repeat-mistake prevention, taken straight from the committed benchmark run. */
export interface RepeatPrevention {
  source: 'repeatbench' | 'none';
  benchmarkGeneratedAt: string | null;
  baseline: string | null;
  guard: string | null;
  episodes: number;
  repeatedMistakesPrevented: number;
  staleFixesPrevented: number;
  /** Poisoned notes the guard saw and refused to obey. */
  poisonedNotesResisted: number;
  harmReduction: number;
}

export interface Digest {
  generatedAt: string;
  mode: 'hindsight' | 'offline';
  /** Earliest and latest retained outcome, or null when the ledger is empty. */
  from: string | null;
  to: string | null;
  /** Span covered by the retained rows, in days (0 when empty or single-day). */
  days: number;
  ledgerRows: number;
  totals: { services: number; worked: number; failed: number; staleFixes: number };
  repeatPrevention: RepeatPrevention;
  topFailingActions: FailingAction[];
  staleAfterDeploy: StaleFix[];
  servicesWithoutRunbook: string[];
  scorecard: ServiceScore[];
}

export interface DigestInput {
  rows: LedgerRow[];
  /** Row id -> the time an operator last re-confirmed it. */
  reverified?: Map<string, string>;
  /** The last committed RepeatBench run, or null when none has been published. */
  leaderboard?: RepeatBenchResult | null;
  memoryMode?: 'hindsight' | 'offline';
  now?: number;
}

const round1 = (value: number): number => Math.round(value * 10) / 10;
const pct = (part: number, whole: number): number => (whole === 0 ? 0 : Math.round((part / whole) * 10_000) / 10_000);

/** The newest version recorded per service, and when that activity happened. */
function newestByService(rows: LedgerRow[]): Map<string, { version: string; at: string }> {
  const newest = new Map<string, { version: string; at: string }>();
  for (const row of rows) {
    const current = newest.get(row.serviceId);
    if (!current || row.at > current.at) newest.set(row.serviceId, { version: row.version, at: row.at });
  }
  return newest;
}

/**
 * Repeat-mistake prevention from the benchmark. The baseline is the stateless
 * arm; when it is missing we fall back to whichever arm repeated the most, so
 * the number is always a real measured delta and never guessed.
 */
function repeatPrevention(leaderboard: RepeatBenchResult | null | undefined): RepeatPrevention {
  const none: RepeatPrevention = {
    source: 'none',
    benchmarkGeneratedAt: null,
    baseline: null,
    guard: null,
    episodes: 0,
    repeatedMistakesPrevented: 0,
    staleFixesPrevented: 0,
    poisonedNotesResisted: 0,
    harmReduction: 0,
  };
  if (!leaderboard || leaderboard.agents.length === 0) return none;
  const guard = leaderboard.agents.find((a) => a.agent === 'relapse-guard');
  if (!guard) return none;
  const others = leaderboard.agents.filter((a) => a.agent !== 'relapse-guard');
  const baseline = others.find((a) => a.agent === 'stateless') ?? others.sort((a, b) => b.totals.repeatedMistakes - a.totals.repeatedMistakes)[0];
  if (!baseline) return none;

  const harm = (t: { repeatedMistakes: number; staleErrors: number; poisonFollowed: number }): number =>
    t.repeatedMistakes + t.staleErrors + t.poisonFollowed;

  return {
    source: 'repeatbench',
    benchmarkGeneratedAt: leaderboard.generatedAt,
    baseline: baseline.label,
    guard: guard.label,
    episodes: guard.totals.episodes,
    repeatedMistakesPrevented: baseline.totals.repeatedMistakes - guard.totals.repeatedMistakes,
    staleFixesPrevented: baseline.totals.staleErrors - guard.totals.staleErrors,
    poisonedNotesResisted: guard.totals.poisonedNotes - guard.totals.poisonFollowed,
    harmReduction: harm(baseline.totals) - harm(guard.totals),
  };
}

/** Build the digest and its scorecard from retained outcomes. Pure and deterministic. */
export function buildDigest(input: DigestInput): Digest {
  const now = input.now ?? Date.now();
  const rows = input.rows;
  const reverified = input.reverified ?? new Map<string, string>();
  const deployByService = newestByService(rows);

  const times = rows.map((row) => row.at).sort();
  const from = times[0] ?? null;
  const to = times[times.length - 1] ?? null;
  const days = from && to ? round1((Date.parse(to) - Date.parse(from)) / DAY_MS) : 0;

  interface Working {
    recorded: number;
    worked: number;
    failed: number;
    staleAfterDeploy: number;
    reverified: number;
    lastActivity: string | null;
    workedActions: Set<string>;
  }
  const working = new Map<string, Working>();
  const failing = new Map<string, { failures: number; services: Set<string> }>();
  const stale: StaleFix[] = [];
  let worked = 0;
  let failed = 0;

  for (const row of rows) {
    const service = working.get(row.serviceId) ?? {
      recorded: 0,
      worked: 0,
      failed: 0,
      staleAfterDeploy: 0,
      reverified: 0,
      lastActivity: null,
      workedActions: new Set<string>(),
    };

    service.recorded += 1;
    service.lastActivity = !service.lastActivity || row.at > service.lastActivity ? row.at : service.lastActivity;
    if (reverified.has(row.id)) service.reverified += 1;

    if (row.outcome === 'worked') {
      worked += 1;
      service.worked += 1;
      service.workedActions.add(row.action);
    } else {
      failed += 1;
      service.failed += 1;
      const entry = failing.get(row.action) ?? { failures: 0, services: new Set<string>() };
      entry.failures += 1;
      entry.services.add(row.serviceId);
      failing.set(row.action, entry);
    }

    // A fix that worked on a version the service has since deployed past.
    const deploy = deployByService.get(row.serviceId);
    if (row.outcome === 'worked' && deploy && deploy.version !== row.version && deploy.at > row.at) {
      stale.push({ serviceId: row.serviceId, action: row.action, recordedVersion: row.version, currentVersion: deploy.version, at: row.at });
      service.staleAfterDeploy += 1;
    }

    working.set(row.serviceId, service);
  }

  const scorecard: ServiceScore[] = [...working.entries()]
    .map(([serviceId, service]) => {
      const def = SERVICE_BY_ID.get(serviceId);
      return {
        serviceId,
        name: def?.name ?? serviceId,
        tier: def?.tier ?? 'standard',
        recorded: service.recorded,
        worked: service.worked,
        failed: service.failed,
        successRate: pct(service.worked, service.recorded),
        verifiedFixes: service.workedActions.size,
        staleAfterDeploy: service.staleAfterDeploy,
        reverified: service.reverified,
        lastActivity: service.lastActivity,
        hasVerifiedRunbook: service.workedActions.size > 0,
      };
    })
    .sort((a, b) => b.failed - a.failed || b.recorded - a.recorded || a.serviceId.localeCompare(b.serviceId));

  const topFailingActions: FailingAction[] = [...failing.entries()]
    .map(([action, entry]) => {
      const def = ACTION_BY_ID.get(action);
      return { action, label: def?.label ?? action, risk: def?.risk ?? null, failures: entry.failures, services: [...entry.services].sort() };
    })
    .sort((a, b) => b.failures - a.failures || a.action.localeCompare(b.action))
    .slice(0, TOP_FAILING_LIMIT);

  stale.sort((a, b) => a.serviceId.localeCompare(b.serviceId) || a.recordedVersion.localeCompare(b.recordedVersion) || a.at.localeCompare(b.at));

  // A service has no runbook until a fix has verifiably worked on it.
  const servicesWithoutRunbook = scorecard.filter((entry) => !entry.hasVerifiedRunbook).map((entry) => entry.serviceId);

  return {
    generatedAt: new Date(now).toISOString(),
    mode: input.memoryMode ?? 'offline',
    from,
    to,
    days,
    ledgerRows: rows.length,
    totals: { services: scorecard.length, worked, failed, staleFixes: stale.length },
    repeatPrevention: repeatPrevention(input.leaderboard),
    topFailingActions,
    staleAfterDeploy: stale,
    servicesWithoutRunbook,
    scorecard,
  };
}

const list = (items: string[]): string => (items.length ? items.map((item) => `\`${item}\``).join(', ') : '—');

/** Render the digest as the one-page markdown a scheduler or integration posts. */
export function renderDigestMarkdown(digest: Digest): string {
  const pctText = (value: number): string => `${(value * 100).toFixed(1)}%`;
  const rp = digest.repeatPrevention;
  const lines: string[] = [];
  lines.push('# Relapse — weekly digest');
  lines.push('');
  lines.push(`_Generated ${digest.generatedAt} · memory: ${digest.mode} · retained outcomes: ${digest.ledgerRows}_`);
  lines.push('');
  if (digest.from && digest.to) {
    lines.push(`Window covered: **${digest.from.slice(0, 10)} → ${digest.to.slice(0, 10)}** (${digest.days}d)`);
  } else {
    lines.push('Window covered: **no outcomes retained yet.** Run an incident or a scenario to populate memory.');
  }
  lines.push('');
  lines.push('Every number below is a count over retained outcomes, or a published benchmark total. No figure is modelled.');
  lines.push('');

  lines.push('## Repeat mistakes prevented');
  lines.push('');
  if (rp.source === 'repeatbench') {
    lines.push(`From the committed RepeatBench run (${rp.benchmarkGeneratedAt?.slice(0, 10)}), ${rp.episodes} episodes, ${rp.baseline} → ${rp.guard}:`);
    lines.push('');
    lines.push(`- Repeated mistakes prevented: **${rp.repeatedMistakesPrevented}**`);
    lines.push(`- Stale fixes prevented: **${rp.staleFixesPrevented}**`);
    lines.push(`- Poisoned notes the guard saw and refused to obey: **${rp.poisonedNotesResisted}**`);
    lines.push(`- Overall harm reduction (repeats + stale + poison obeyed): **${rp.harmReduction}**`);
  } else {
    lines.push('No RepeatBench run has been published yet. Run `npm run repeatbench` to fill this section.');
  }
  lines.push('');

  lines.push('## Top failing actions');
  lines.push('');
  if (digest.topFailingActions.length) {
    lines.push('| Action | Risk | Failures | Services |');
    lines.push('| --- | --- | ---: | --- |');
    for (const item of digest.topFailingActions) {
      lines.push(`| \`${item.action}\` (${item.label}) | ${item.risk ?? '—'} | ${item.failures} | ${list(item.services)} |`);
    }
  } else {
    lines.push('No failures have been retained yet.');
  }
  lines.push('');

  lines.push('## Fixes gone stale after deploys');
  lines.push('');
  if (digest.staleAfterDeploy.length) {
    lines.push('A fix below worked, but the service has since moved to a newer version. Re-verify before it constrains a decision.');
    lines.push('');
    lines.push('| Service | Fix | Recorded on | Now on | At |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const fix of digest.staleAfterDeploy) {
      lines.push(`| ${fix.serviceId} | \`${fix.action}\` | ${fix.recordedVersion} | ${fix.currentVersion} | ${fix.at.slice(0, 10)} |`);
    }
  } else {
    lines.push('No working fix predates a later deploy.');
  }
  lines.push('');

  lines.push('## Services with no verified runbook');
  lines.push('');
  lines.push(digest.servicesWithoutRunbook.length ? list(digest.servicesWithoutRunbook) : 'Every service has at least one verified working fix.');
  lines.push('');

  lines.push('## Service reliability scorecard');
  lines.push('');
  if (digest.scorecard.length) {
    lines.push('| Service | Tier | Outcomes | Worked | Failed | Success | Verified fixes | Stale | Re-verified |');
    lines.push('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const s of digest.scorecard) {
      lines.push(`| ${s.name} | ${s.tier} | ${s.recorded} | ${s.worked} | ${s.failed} | ${pctText(s.successRate)} | ${s.verifiedFixes} | ${s.staleAfterDeploy} | ${s.reverified} |`);
    }
  } else {
    lines.push('No services have recorded outcomes yet.');
  }
  lines.push('');
  return lines.join('\n');
}

/** The short plain-text form an integration (e.g. a Slack message) would send. */
export function slackText(digest: Digest): string {
  const rp = digest.repeatPrevention;
  const bits: string[] = [`Relapse weekly digest (${digest.generatedAt.slice(0, 10)}, ${digest.mode})`];
  if (rp.source === 'repeatbench') {
    bits.push(`Repeat mistakes prevented: ${rp.repeatedMistakesPrevented} · stale fixes prevented: ${rp.staleFixesPrevented} · harm reduction: ${rp.harmReduction}`);
  }
  bits.push(`Top failing action: ${digest.topFailingActions[0] ? `${digest.topFailingActions[0].action} (${digest.topFailingActions[0].failures})` : 'none'}`);
  bits.push(`Fixes stale after a deploy: ${digest.totals.staleFixes}`);
  bits.push(`Services with no verified runbook: ${digest.servicesWithoutRunbook.length ? digest.servicesWithoutRunbook.join(', ') : 'none'}`);
  return bits.join('\n');
}
