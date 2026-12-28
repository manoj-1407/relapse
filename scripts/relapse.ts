#!/usr/bin/env node
/**
 * The tiny `relapse` CLI — ask Relapse a question from any shell, script or CI
 * job, without wiring up an SDK.
 *
 *   npm run relapse -- ask    --service checkout-api --signature db-pool-exhaustion --version v2 --action restart_pods
 *   npm run relapse -- record --service checkout-api --signature db-pool-exhaustion --version v2 --action raise_pool_size --outcome worked
 *   npm run relapse -- lessons
 *   npm run relapse -- proof
 *
 * It talks to the running HTTP API (the same `POST /api/guard`, `POST /api/outcome`,
 * `GET /api/lessons` and `GET /api/proof` the web app uses), so it is a thin
 * client and nothing more. Point it at any deployment with `--url` or
 * `RELAPSE_URL`; use `--json` for machine-readable output and in scripts.
 *
 * Consecutive commands share one session via a small on-disk cookie jar, so a
 * `record` followed by an `ask` sees the same memory — including in the public
 * per-visitor sandbox demo, where a session otherwise resets every call.
 * Override the jar path with `--cookie-file` or `RELAPSE_COOKIE_FILE`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const DEFAULT_URL = process.env.RELAPSE_URL ?? 'http://localhost:8787';
const COOKIE_FILE = process.env.RELAPSE_COOKIE_FILE ?? join(homedir() || tmpdir(), '.relapse', 'cli-cookies.json');

type Json = Record<string, unknown>;

const argv = process.argv.slice(2);

/** Options that take a value, so the parser knows to consume the next token. */
const VALUE_FLAGS = new Set([
  'service',
  'signature',
  'version',
  'action',
  'outcome',
  'note',
  'domain',
  'env',
  'url',
  'session',
  'cookie-file',
]);

interface Options {
  service?: string;
  signature?: string;
  version?: string;
  action?: string;
  outcome?: string;
  note?: string;
  domain?: string;
  env?: string;
  url: string;
  session?: string;
  cookieFile?: string;
  json: boolean;
  help: boolean;
}

function parseArgs(args: string[]): { command: string | undefined; options: Options; unknown: string[] } {
  const options: Options = { url: DEFAULT_URL, json: false, help: false };
  const unknown: string[] = [];
  let command: string | undefined;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--json') {
      options.json = true;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    if (arg.startsWith('--')) {
      const name = arg.slice(2);
      if (!VALUE_FLAGS.has(name)) {
        unknown.push(arg);
        continue;
      }
      const value = args[i + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new Error(`${arg} needs a value`);
      }
      (options as unknown as Json)[name.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase())] = value;
      i += 1;
      continue;
    }
    if (!command) command = arg;
    else unknown.push(arg);
  }
  return { command, options, unknown };
}

function usage(): void {
  console.log(`relapse — ask the on-call memory before you act

USAGE
  relapse <command> [options]

COMMANDS
  ask       Guard one proposed action on one service version and print the verdict.
  record    Record what actually happened after an action ran (worked | failed).
  lessons   Ask the memory what on-call has learned so far.
  proof     Read-only probe of the connected memory backend (offline vs Hindsight).

ASK / RECORD OPTIONS
  --service <id>     service id, e.g. checkout-api
  --signature <id>   failure signature, e.g. db-pool-exhaustion
  --version <v>      service version, e.g. v2
  --action <id>      the action to guard / that ran, e.g. restart_pods
  --outcome <o>      record only: worked | failed
  --note <text>      record only: optional operator note (redacted, never evidence)
  --domain <d>       sre | coding | ci   (default: sre)
  --env <e>          prod | nonprod

GLOBAL OPTIONS
  --url <base>       API base URL          (default: $RELAPSE_URL or http://localhost:8787)
  --session <value>  operator session cookie value, for login-gated deployments
  --cookie-file <p>  where to keep the session cookie jar (default: ~/.relapse/cli-cookies.json)
  --json             print the raw JSON response instead of a summary
  --help             this message
`);
}

const c = {
  dim: (s: string) => (process.stdout.isTTY ? `\u001b[2m${s}\u001b[0m` : s),
  bold: (s: string) => (process.stdout.isTTY ? `\u001b[1m${s}\u001b[0m` : s),
  green: (s: string) => (process.stdout.isTTY ? `\u001b[32m${s}\u001b[0m` : s),
  red: (s: string) => (process.stdout.isTTY ? `\u001b[31m${s}\u001b[0m` : s),
  yellow: (s: string) => (process.stdout.isTTY ? `\u001b[33m${s}\u001b[0m` : s),
  cyan: (s: string) => (process.stdout.isTTY ? `\u001b[36m${s}\u001b[0m` : s),
};

function readJar(file: string): Record<string, string> {
  try {
    if (!existsSync(file)) return {};
    return JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>;
  } catch {
    return {};
  }
}

function writeJar(file: string, jar: Record<string, string>): void {
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(jar, null, 2));
  } catch {
    // A read-only home directory must not break the command.
  }
}

const cookieFile = (options: Options): string => options.cookieFile ?? COOKIE_FILE;

async function call(options: Options, path: string, init?: RequestInit): Promise<Json> {
  const jar = readJar(cookieFile(options));
  const headers: Record<string, string> = { accept: 'application/json' };
  if (init?.body) headers['content-type'] = 'application/json';
  if (options.session) jar['relapse_session'] = options.session;
  const cookie = Object.entries(jar).map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('; ');
  if (cookie) headers.cookie = cookie;
  const res = await fetch(`${options.url.replace(/\/+$/, '')}${path}`, { ...init, headers });
  absorbCookies(res, jar, cookieFile(options));
  const text = await res.text();
  let data: Json;
  try {
    data = (text ? JSON.parse(text) : {}) as Json;
  } catch {
    data = { error: text || res.statusText };
  }
  if (!res.ok) {
    const message = typeof data.error === 'string' ? data.error : res.statusText;
    throw new Error(`${path} → ${res.status} ${message}`);
  }
  return data;
}

/** Keep visitor/session cookies on disk so a sandbox survives between commands. */
function absorbCookies(res: { headers: unknown }, jar: Record<string, string>, file: string): void {
  const headers = res.headers as { getSetCookie?: () => string[]; get?: (name: string) => string | null };
  let lines: string[] = [];
  if (typeof headers.getSetCookie === 'function') lines = headers.getSetCookie();
  else if (typeof headers.get === 'function') {
    const single = headers.get('set-cookie');
    if (single) lines = [single];
  }
  if (!lines.length) return;
  for (const line of lines) {
    const pair = line.split(';')[0] ?? '';
    const index = pair.indexOf('=');
    if (index < 0) continue;
    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    if (!name) continue;
    if (value === '') delete jar[name];
    else jar[name] = decodeURIComponent(value);
  }
  writeJar(file, jar);
}

function require_(options: Options, keys: (keyof Options)[]): void {
  const missing = keys.filter((k) => !options[k]);
  if (missing.length) throw new Error(`missing required option(s): ${missing.map((k) => `--${k}`).join(', ')}`);
}

function verdictTone(verdict: string): (s: string) => string {
  if (verdict === 'allow') return c.green;
  if (verdict === 'stale') return c.cyan;
  return c.red; // block | escalate both stop the action
}

function printVerdict(data: Json): void {
  const verdict = String(data.verdict ?? 'unknown');
  const tone = verdictTone(verdict);
  console.log(`\n  ${tone(c.bold(verdict.toUpperCase()))}  ${c.dim(String(data.reason ?? ''))}`);
  console.log(`  ${c.dim('subject')}  ${String(data.subject ?? '')}  ${c.dim('@')} ${String(data.version ?? '')}`);
  const alternatives = Array.isArray(data.alternatives) ? (data.alternatives as string[]) : [];
  if (alternatives.length) {
    console.log(`\n  ${c.dim('verified alternatives (best first)')}`);
    for (const action of alternatives) console.log(`    ${c.green('→')} ${action}`);
  } else {
    console.log(`\n  ${c.dim('no verified alternative on this version yet')}`);
  }
  const evidence = Array.isArray(data.evidence) ? (data.evidence as Json[]) : [];
  if (evidence.length) {
    console.log(`\n  ${c.dim('evidence (newest first)')}`);
    for (const item of evidence.slice(0, 6)) {
      const cls = String(item.class ?? '');
      const tag = cls === 'verified' ? c.green(cls) : cls === 'observation' ? c.cyan(cls) : c.dim(cls);
      console.log(`    [${tag}] ${String(item.text ?? '')}`);
    }
  }
  console.log(`\n  ${c.dim(`memory: ${String(data.memoryMode ?? '')} · request ${String(data.requestId ?? '')}`)}\n`);
}

async function main(): Promise<number> {
  const { command, options, unknown } = parseArgs(argv);

  if (options.help || !command) {
    usage();
    return command || options.help ? 0 : 1;
  }
  if (unknown.length) throw new Error(`unexpected argument(s): ${unknown.join(', ')} (try --help)`);

  const context = () => ({ version: options.version ?? '', signature: options.signature ?? '', ...(options.env ? { env: options.env } : {}) });

  switch (command) {
    case 'ask': {
      require_(options, ['service', 'signature', 'version', 'action']);
      const body = {
        domain: options.domain ?? 'sre',
        subject: options.service,
        context: context(),
        proposedAction: options.action,
      };
      const data = await call(options, '/api/guard', { method: 'POST', body: JSON.stringify(body) });
      if (options.json) console.log(JSON.stringify(data, null, 2));
      else printVerdict(data);
      const verdict = String(data.verdict ?? '');
      return verdict === 'block' || verdict === 'escalate' ? 1 : 0;
    }
    case 'record': {
      require_(options, ['service', 'signature', 'version', 'action', 'outcome']);
      if (options.outcome !== 'worked' && options.outcome !== 'failed') throw new Error('--outcome must be worked or failed');
      const body = {
        domain: options.domain ?? 'sre',
        subject: options.service,
        context: context(),
        action: options.action,
        outcome: options.outcome,
        ...(options.note ? { note: options.note } : {}),
      };
      const data = await call(options, '/api/outcome', { method: 'POST', body: JSON.stringify(body) });
      if (options.json) console.log(JSON.stringify(data, null, 2));
      else console.log(`\n  ${c.green('recorded')} ${options.action} ${c.dim(`(${options.outcome})`)} · ${c.dim(`redacted ${String(data.redacted ?? 0)} secret(s)`)}\n`);
      return 0;
    }
    case 'lessons': {
      const data = await call(options, '/api/lessons');
      if (options.json) console.log(JSON.stringify(data, null, 2));
      else {
        console.log(`\n${c.bold('What on-call has learned')}  ${c.dim(`memory: ${String(data.memoryMode ?? '')}`)}\n`);
        console.log(String(data.text ?? '').replace(/^/gm, '  '));
        const basedOn = Array.isArray(data.basedOn) ? (data.basedOn as string[]) : [];
        if (basedOn.length) {
          console.log(`\n  ${c.dim(`based on ${basedOn.length} memory row(s)`)}`);
          for (const row of basedOn.slice(0, 8)) console.log(`    ${c.dim('·')} ${row}`);
        }
        console.log('');
      }
      return 0;
    }
    case 'proof': {
      const data = await call(options, '/api/proof');
      if (options.json) console.log(JSON.stringify(data, null, 2));
      else {
        const mode = String(data.mode ?? 'unknown');
        console.log(`\n${c.bold('Memory backend proof')}  ${mode === 'hindsight' ? c.green(mode) : c.yellow(mode)}  ${c.dim(`bank ${String(data.bank ?? '')}`)}\n`);
        const probe = data.probe as Json | null | undefined;
        if (probe) {
          console.log(`  api_version  ${String(probe.apiVersion ?? '')}`);
          const features = Array.isArray(probe.features) ? (probe.features as string[]) : [];
          console.log(`  features     ${features.join(', ') || 'none'}`);
          for (const key of ['retained', 'observations', 'directives', 'mentalModels']) {
            if (probe[key] !== undefined) console.log(`  ${key.padEnd(12)} ${String(probe[key])}`);
          }
        } else {
          console.log(`  ${c.yellow('offline mirror — not live Hindsight')}`);
        }
        console.log('');
      }
      return 0;
    }
    default:
      throw new Error(`unknown command "${command}" (try --help)`);
  }
}

void main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    console.error(`\n  ${c.red('relapse:')} ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  });
