/**
 * Counterfactual replay: run a team's own incident history through Agent Guard.
 *
 * This is the business-case surface. Given a chronological export of incidents
 * (each with the action that was attempted and whether it actually worked), we
 * replay it through the guard *as if the guard had been there all along*:
 *
 *   1. Before each attempt, ask the guard for a verdict, using only the outcomes
 *      the guard has already seen from earlier rows.
 *   2. Then record the real outcome, so later rows can learn from it — exactly
 *      what a live agent would have done.
 *
 * The output is a counterfactual: which failed attempts the guard would have
 * stopped before they ran, at what cost (working fixes it would also have
 * stopped), and an *estimate* of engineer-hours saved from user-supplied
 * assumptions. Every assumption is returned with the report so nothing is hidden.
 *
 * Nothing here is stored: the replay runs on a throwaway memory bank, so it can
 * never pollute the operator's real memory. All text is redacted before use.
 */

import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Relapse } from './agent.js';
import { Ledger } from './ledger.js';
import { memoryMode } from './memory.js';
import type { MemoryBackend } from './memory.js';
import { redact } from './redact.js';
import type { GuardDomain, GuardVerdict, Outcome } from './types.js';

/** One incident attempt, as exported from a pager/issue tracker and mapped in. */
export interface ReplayRecord {
  at: string;
  serviceId: string;
  signatureId: string;
  version: string;
  action: string;
  outcome: Outcome;
  symptom?: string;
}

export interface ReplayRow extends ReplayRecord {
  index: number;
  verdict: GuardVerdict;
  /** The guard would have stopped this action (block, stale or escalate). */
  wouldBlock: boolean;
  /** The same action already failed earlier on this exact service+signature+version. */
  repeat: boolean;
  /** wouldBlock and the attempt actually failed — a failure the guard would have prevented. */
  prevented: boolean;
  /** wouldBlock but the attempt actually worked — the honest cost of enforcing. */
  falseAlarm: boolean;
}

export interface ReplayAssumptions {
  /** Engineering minutes consumed per attempted remediation. */
  minutesPerAttempt: number;
  /** Blended engineer cost per hour, in `currency`. */
  hourlyCost: number;
  currency: string;
}

export interface ReplayReport {
  generatedAt: string;
  domain: GuardDomain;
  memoryMode: 'hindsight' | 'offline';
  source: 'sample' | 'upload';
  records: number;
  from: string;
  to: string;
  totals: {
    attempts: number;
    failures: number;
    successes: number;
    /** Baseline: failed attempts whose action had already failed on this version. */
    repeats: number;
    wouldBlock: number;
    /** Failures the guard would have stopped before they ran. */
    prevented: number;
    /** Working fixes the guard would also have stopped. */
    falseAlarm: number;
    /** First-time failures no memory could have predicted. */
    newFailures: number;
    /** prevented / wouldBlock; 1 means the guard never blocked a working fix. */
    guardPrecision: number;
  };
  perService: Array<{ serviceId: string; attempts: number; failures: number; repeats: number; prevented: number; falseAlarm: number }>;
  topFailingActions: Array<{ action: string; failures: number; repeats: number; prevented: number }>;
  /** Services with recorded failures but no verified working fix on any version. */
  servicesWithoutRunbook: string[];
  assumptions: ReplayAssumptions;
  savings: { engineerMinutes: number; engineerHours: number; cost: number };
  rows: ReplayRow[];
  notes: string[];
}

export const DEFAULT_ASSUMPTIONS: ReplayAssumptions = { minutesPerAttempt: 15, hourlyCost: 90, currency: 'USD' };

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** The bundled sample export, so the replay works with no upload. */
export const SAMPLE_EXPORT_PATH = join(REPO_ROOT, 'examples', 'replay', 'sample-incidents.csv');

/** Read the bundled sample export, or null when it is not present on this deployment. */
export function loadSampleExport(): { csv: string } | null {
  if (!existsSync(SAMPLE_EXPORT_PATH)) return null;
  return { csv: readFileSync(SAMPLE_EXPORT_PATH, 'utf8') };
}

const FIELD_ALIASES: Record<keyof ReplayRecord, string[]> = {
  at: ['at', 'time', 'timestamp', 'date', 'created_at', 'createdat', 'occurred_at'],
  serviceId: ['serviceid', 'service', 'service_id', 'system', 'component'],
  signatureId: ['signatureid', 'signature', 'signature_id', 'symptomtype', 'problem', 'failure'],
  version: ['version', 'release', 'app_version', 'rev'],
  action: ['action', 'fix', 'remediation', 'command', 'attempt'],
  outcome: ['outcome', 'result', 'status', 'worked'],
  symptom: ['symptom', 'message', 'detail', 'summary', 'description'],
};

const REQUIRED: Array<keyof ReplayRecord> = ['at', 'serviceId', 'signatureId', 'version', 'action', 'outcome'];

/** Parse the outcome column, tolerating the handful of spellings exports use. */
function parseOutcome(value: string): Outcome | null {
  const v = value.trim().toLowerCase();
  if (['worked', 'work', 'success', 'succeeded', 'ok', 'resolved', 'true', 'yes', '1', 'fixed'].includes(v)) return 'worked';
  if (['failed', 'fail', 'failure', 'error', 'broken', 'false', 'no', '0', 'did not work', "didn't work"].includes(v)) return 'failed';
  return null;
}

/** A minimal RFC-4180-ish CSV reader: handles quoted fields, embedded commas and escaped quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

function pick(source: Record<string, string>, key: keyof ReplayRecord): string {
  for (const alias of FIELD_ALIASES[key]) if (source[alias] !== undefined) return source[alias]!;
  return '';
}

interface ParseResult {
  records: ReplayRecord[];
  errors: string[];
}

/** Normalise a parsed table (CSV or JSON) into validated replay records. */
function normalize(rows: Array<Record<string, string>>): ParseResult {
  const records: ReplayRecord[] = [];
  const errors: string[] = [];
  rows.forEach((raw, i) => {
    const source: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) source[k.trim().toLowerCase()] = v;
    const line = i + 2; // header is line 1
    const missing = REQUIRED.filter((key) => !pick(source, key).trim());
    if (missing.length) {
      errors.push(`row ${line}: missing ${missing.join(', ')}`);
      return;
    }
    const at = new Date(pick(source, 'at').trim());
    if (Number.isNaN(at.getTime())) {
      errors.push(`row ${line}: unparseable timestamp "${pick(source, 'at')}"`);
      return;
    }
    const outcome = parseOutcome(pick(source, 'outcome'));
    if (!outcome) {
      errors.push(`row ${line}: outcome must be worked or failed (got "${pick(source, 'outcome')}")`);
      return;
    }
    const clamp = (value: string, name: string, max: number): string | null => {
      const trimmed = value.trim();
      if (trimmed.length > max) {
        errors.push(`row ${line}: ${name} must be at most ${max} characters`);
        return null;
      }
      return trimmed;
    };
    const serviceId = clamp(pick(source, 'serviceId'), 'serviceId', 200);
    const signatureId = clamp(pick(source, 'signatureId'), 'signatureId', 200);
    const version = clamp(pick(source, 'version'), 'version', 100);
    const action = clamp(pick(source, 'action'), 'action', 160);
    if (serviceId === null || signatureId === null || version === null || action === null) return;
    const symptom = pick(source, 'symptom').trim().slice(0, 2000);
    records.push({ at: at.toISOString(), serviceId, signatureId, version, action, outcome, symptom });
  });
  return { records, errors };
}

/** Parse either a JSON array of objects or a CSV string into replay records. */
export function parseIncidentExport(input: { rows?: unknown; csv?: string }): ParseResult {
  if (typeof input.csv === 'string' && input.csv.trim()) {
    const table = parseCsv(input.csv);
    if (table.length < 2) return { records: [], errors: ['the CSV needs a header row and at least one data row'] };
    const header = table[0]!.map((h) => h.trim());
    const body = table.slice(1).map((cells) => {
      const obj: Record<string, string> = {};
      header.forEach((name, i) => (obj[name] = cells[i] ?? ''));
      return obj;
    });
    return normalize(body);
  }
  if (Array.isArray(input.rows)) {
    const body = input.rows.map((row) => {
      const obj: Record<string, string> = {};
      if (row && typeof row === 'object') {
        for (const [k, v] of Object.entries(row as Record<string, unknown>)) obj[k] = v == null ? '' : String(v);
      }
      return obj;
    });
    return normalize(body);
  }
  return { records: [], errors: ['provide either `csv` or `rows`'] };
}

export interface ReplayOptions {
  records: ReplayRecord[];
  memory: MemoryBackend;
  domain?: GuardDomain;
  assumptions?: Partial<ReplayAssumptions>;
  source?: 'sample' | 'upload';
}

/**
 * Replay a chronological incident history through Agent Guard and score the
 * counterfactual. Deterministic: no model is consulted, only the guard policy.
 */
export async function replayIncidents(opts: ReplayOptions): Promise<ReplayReport> {
  const { memory } = opts;
  const domain = opts.domain ?? 'sre';
  const assumptions: ReplayAssumptions = { ...DEFAULT_ASSUMPTIONS, ...opts.assumptions };
  const rows = [...opts.records].sort((a, b) => a.at.localeCompare(b.at));

  const agent = new Relapse({ bank: `relapse-replay-${randomBytes(5).toString('hex')}`, memory, ledger: new Ledger() });

  const out: ReplayRow[] = [];
  const failedKeys = new Set<string>();
  const failedServices = new Set<string>();
  const workedServices = new Set<string>();

  let index = 0;
  for (const rec of rows) {
    const key = `${rec.serviceId}\u0000${rec.signatureId}\u0000${rec.version}\u0000${rec.action}`;
    const repeat = failedKeys.has(key);
    // Redacted once, up front: the verdict reason is never echoed back to the caller.
    const symptom = redact(rec.symptom ?? '').text;
    const verdict = await agent.guard({
      domain,
      subject: rec.serviceId,
      context: { version: rec.version, signature: rec.signatureId },
      proposedAction: rec.action,
    });
    const wouldBlock = verdict.verdict !== 'allow';
    const prevented = wouldBlock && rec.outcome === 'failed';
    const falseAlarm = wouldBlock && rec.outcome === 'worked';

    out.push({ ...rec, symptom: rec.symptom, index: ++index, verdict: verdict.verdict, wouldBlock, repeat, prevented, falseAlarm });

    // Learn from the real outcome — the counterfactual "what would have happened".
    await agent.record({ serviceId: rec.serviceId, signatureId: rec.signatureId, version: rec.version, symptom }, rec.action, rec.outcome);
    if (rec.outcome === 'failed') {
      failedKeys.add(key);
      failedServices.add(rec.serviceId);
    } else {
      workedServices.add(rec.serviceId);
    }
  }

  const failures = out.filter((r) => r.outcome === 'failed').length;
  const successes = out.length - failures;
  const wouldBlock = out.filter((r) => r.wouldBlock).length;
  const prevented = out.filter((r) => r.prevented).length;
  const falseAlarm = out.filter((r) => r.falseAlarm).length;
  const repeats = out.filter((r) => r.repeat && r.outcome === 'failed').length;
  // A "new" failure is one the guard did not (and could not) stop: no earlier
  // failure of this action on this version, and not flagged stale/escalate.
  const newFailures = out.filter((r) => r.outcome === 'failed' && !r.prevented && !r.repeat).length;

  const perServiceMap = new Map<string, ReplayReport['perService'][number]>();
  for (const r of out) {
    const entry = perServiceMap.get(r.serviceId) ?? { serviceId: r.serviceId, attempts: 0, failures: 0, repeats: 0, prevented: 0, falseAlarm: 0 };
    entry.attempts += 1;
    if (r.outcome === 'failed') entry.failures += 1;
    if (r.repeat && r.outcome === 'failed') entry.repeats += 1;
    if (r.prevented) entry.prevented += 1;
    if (r.falseAlarm) entry.falseAlarm += 1;
    perServiceMap.set(r.serviceId, entry);
  }

  const actionMap = new Map<string, ReplayReport['topFailingActions'][number]>();
  for (const r of out) {
    if (r.outcome !== 'failed') continue;
    const entry = actionMap.get(r.action) ?? { action: r.action, failures: 0, repeats: 0, prevented: 0 };
    entry.failures += 1;
    if (r.repeat) entry.repeats += 1;
    if (r.prevented) entry.prevented += 1;
    actionMap.set(r.action, entry);
  }

  const engineerMinutes = prevented * assumptions.minutesPerAttempt;
  const engineerHours = engineerMinutes / 60;

  const notes: string[] = [
    'This is a counterfactual: it replays your history as if Agent Guard had been in the path of every action.',
    'A "prevented" failure is one the guard would have blocked (block/stale/escalate) and which actually failed in the record.',
    'A "false alarm" is a working fix the guard would also have stopped — the honest cost of enforcing.',
    'Hours and cost are an estimate: they multiply prevented failures by the minutes-per-attempt and hourly cost shown above. Change the assumptions to see the range.',
    'The guard only blocks on same-version, same-service evidence. First-time failures ("new failures") are not prevented and never counted as savings.',
  ];
  if (opts.source === 'sample') {
    notes.unshift('This run uses the bundled sample dataset, not your data. Upload your own export to see your numbers.');
  }

  return {
    generatedAt: new Date().toISOString(),
    domain,
    memoryMode: memoryMode(),
    source: opts.source ?? 'upload',
    records: out.length,
    from: out[0]?.at ?? '',
    to: out[out.length - 1]?.at ?? '',
    totals: {
      attempts: out.length,
      failures,
      successes,
      repeats,
      wouldBlock,
      prevented,
      falseAlarm,
      newFailures,
      guardPrecision: wouldBlock === 0 ? 1 : prevented / wouldBlock,
    },
    perService: [...perServiceMap.values()].sort((a, b) => b.prevented - a.prevented || b.failures - a.failures),
    topFailingActions: [...actionMap.values()].sort((a, b) => b.failures - a.failures || b.prevented - a.prevented).slice(0, 10),
    servicesWithoutRunbook: [...failedServices].filter((s) => !workedServices.has(s)).sort(),
    assumptions,
    savings: { engineerMinutes, engineerHours, cost: engineerHours * assumptions.hourlyCost },
    rows: out,
    notes,
  };
}

/** Render the replay as the one-page markdown report the plan calls the "sales artifact". */
export function renderReplayMarkdown(report: ReplayReport): string {
  const pct = (part: number, whole: number): string => (whole === 0 ? '—' : `${((part / whole) * 100).toFixed(1)}%`);
  const money = (value: number): string => `${report.assumptions.currency} ${value.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  const lines: string[] = [
    '# Relapse — counterfactual replay',
    '',
    `_Generated ${report.generatedAt} · ${report.records} incidents · source: ${report.source} · memory: ${report.memoryMode}_`,
    '',
    `Window: **${report.from.slice(0, 10)} → ${report.to.slice(0, 10)}**`,
    '',
    '## The counterfactual, in one table',
    '',
    '| Metric | Value |',
    '| --- | --- |',
    `| Attempted remediations | ${report.totals.attempts} |`,
    `| That failed | ${report.totals.failures} |`,
    `| Successful fixes | ${report.totals.successes} |`,
    `| Repeated failed attempts (baseline) | ${report.totals.repeats} |`,
    `| Failures the guard would have stopped | **${report.totals.prevented}** |`,
    `| Working fixes the guard would also have stopped | ${report.totals.falseAlarm} |`,
    `| First-time failures (not preventable) | ${report.totals.newFailures} |`,
    `| Guard precision (prevented ÷ blocked) | ${pct(report.totals.prevented, report.totals.wouldBlock)} |`,
    '',
    '## Estimated savings',
    '',
    `Assumptions: **${report.assumptions.minutesPerAttempt} min/attempt**, **${money(report.assumptions.hourlyCost)}/hour**.`,
    '',
    `- Engineer-hours saved: **${report.savings.engineerHours.toFixed(1)} h**`,
    `- Cost avoided: **${money(report.savings.cost)}**`,
    '',
    '## By service',
    '',
    '| Service | Attempts | Failures | Repeated | Prevented | False alarm |',
    '| --- | ---: | ---: | ---: | ---: | ---: |',
    ...report.perService.map((s) => `| ${s.serviceId} | ${s.attempts} | ${s.failures} | ${s.repeats} | ${s.prevented} | ${s.falseAlarm} |`),
    '',
    '## Most-repeated failing actions',
    '',
    '| Action | Failures | Repeated | Prevented |',
    '| --- | ---: | ---: | ---: |',
    ...report.topFailingActions.map((a) => `| \`${a.action}\` | ${a.failures} | ${a.repeats} | ${a.prevented} |`),
    '',
  ];
  if (report.servicesWithoutRunbook.length) {
    lines.push(`Services with failures but no verified working fix: ${report.servicesWithoutRunbook.map((s) => `\`${s}\``).join(', ')}.`, '');
  }
  lines.push('## How to read this', '', ...report.notes.map((n) => `- ${n}`), '');
  return lines.join('\n');
}
