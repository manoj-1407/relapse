import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

import type { GuardDomain, GuardEnv, GuardVerdict, PolicyRule, Risk } from './types.js';

/**
 * Policy as code: the second constraint on Agent Guard.
 *
 * Memory decides what is *known* to work or fail on a version. Policy decides
 * what an agent is *allowed* to do without a human. The two are deliberately
 * separate: a memory layer can learn that a fix worked and still be overruled by
 * a rule that says "never auto-run in production".
 *
 * Rules live in `relapse.policy.yaml`, are validated with Zod, and can only
 * tighten a verdict — never loosen one. Pure and deterministic, so it runs the
 * same offline as live.
 */

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..');

/** Blast-radius ordering, weakest first. Mirrors the catalog's action risk. */
export const RISK_ORDER: Record<Risk, number> = { low: 0, medium: 1, high: 2 };

export interface DomainPolicy {
  maxStrikes: number;
  requireApprovalAtOrAbove: Risk;
  neverAutoRunInProd: boolean;
  ttlDays: number;
  allowedActions: string[];
  blockedActions: string[];
}

export interface Policy {
  version: number;
  /** Where the active policy came from, so the UI never has to guess. */
  source: 'file' | 'default';
  path: string;
  /** Set when a policy file existed but could not be loaded or validated. */
  error?: string;
  defaults: DomainPolicy;
  domains: Record<GuardDomain, DomainPolicy>;
}

export interface PolicyInput {
  domain: GuardDomain;
  action: string;
  env: GuardEnv;
  /** The catalog blast radius of the action, when the action is a known one. */
  risk?: Risk;
  /** The verdict memory alone produced. Policy may only tighten it. */
  verdict: GuardVerdict;
  /** Distinct actions already verified to fail on this version. */
  strikes: number;
}

export interface PolicyOutcome {
  rule: PolicyRule;
  verdict: GuardVerdict;
  reason: string;
  requiresApproval: boolean;
}

export const DEFAULT_DOMAIN: DomainPolicy = {
  maxStrikes: 3,
  requireApprovalAtOrAbove: 'high',
  neverAutoRunInProd: true,
  ttlDays: 30,
  allowedActions: [],
  blockedActions: [],
};

/**
 * The policy used when no `relapse.policy.yaml` is present. Kept in code so the
 * product has an auditable default that a missing file cannot silently change.
 */
export const DEFAULT_POLICY: Policy = {
  version: 1,
  source: 'default',
  path: '',
  defaults: { ...DEFAULT_DOMAIN },
  domains: {
    sre: { ...DEFAULT_DOMAIN },
    coding: { ...DEFAULT_DOMAIN, maxStrikes: 5, requireApprovalAtOrAbove: 'medium', neverAutoRunInProd: false },
    ci: { ...DEFAULT_DOMAIN, maxStrikes: 4, ttlDays: 14 },
  },
};

/** The Zod shape of one domain policy. Every field has a safe range. */
const domainPolicySchema = z.object({
  maxStrikes: z.number().int().min(1).max(20),
  requireApprovalAtOrAbove: z.enum(['low', 'medium', 'high']),
  neverAutoRunInProd: z.boolean(),
  ttlDays: z.number().int().min(1).max(3650),
  allowedActions: z.array(z.string().min(1).max(200)).max(500),
  blockedActions: z.array(z.string().min(1).max(200)).max(500),
});

const policyFileSchema = z
  .object({
    version: z.number().int().min(1).max(100),
    defaults: domainPolicySchema.partial(),
    domains: z
      .object({
        sre: domainPolicySchema.partial(),
        coding: domainPolicySchema.partial(),
        ci: domainPolicySchema.partial(),
      })
      .partial(),
  })
  .partial();

export type PolicyFileInput = z.input<typeof policyFileSchema>;

/* ── A tiny YAML subset parser ─────────────────────────────────────────────────
 * The policy file is deliberately small: nested mappings, scalar values and
 * scalar lists. Rather than pull in a YAML dependency and widen the audit
 * surface, we parse exactly that subset and let Zod validate the result. Anything
 * the parser cannot understand fails Zod validation and the guard falls back to
 * the safe default — it never guesses.
 */

interface YLine {
  indent: number;
  text: string;
}

/** Remove an unquoted trailing `#` comment. */
function stripComment(line: string): string {
  let single = false;
  let double = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === "'" && !double) single = !single;
    else if (ch === '"' && !single) double = !double;
    else if (ch === '#' && !single && !double && (i === 0 || /\s/.test(line[i - 1] as string))) return line.slice(0, i);
  }
  return line;
}

function tokenize(text: string): YLine[] {
  const lines: YLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const stripped = stripComment(raw).replace(/\s+$/, '');
    if (!stripped.trim()) continue;
    const indent = stripped.length - stripped.trimStart().length;
    lines.push({ indent, text: stripped.trim() });
  }
  return lines;
}

function parseScalar(raw: string): unknown {
  const value = raw.trim();
  if (value === '') return '';
  if (value === '[]') return [];
  if (value === '{}') return {};
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value === 'null' || value === '~') return null;
  if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
    return value.slice(1, -1);
  }
  if (value.startsWith('[') && value.endsWith(']')) {
    const inner = value.slice(1, -1).trim();
    return inner ? inner.split(',').map((part) => parseScalar(part)) : [];
  }
  if (/^-?\d+$/.test(value)) return Number.parseInt(value, 10);
  if (/^-?\d*\.\d+$/.test(value)) return Number.parseFloat(value);
  return value;
}

/** Parse the policy YAML subset into a plain object. */
export function parseYamlSubset(text: string): Record<string, unknown> {
  const lines = tokenize(text);
  let i = 0;

  const parseBlock = (indent: number): unknown => {
    const first = lines[i];
    if (first && (first.text === '-' || first.text.startsWith('- '))) return parseList(indent);
    return parseMap(indent);
  };

  function parseList(indent: number): unknown[] {
    const out: unknown[] = [];
    while (i < lines.length) {
      const line = lines[i] as YLine;
      if (line.indent !== indent || !(line.text === '-' || line.text.startsWith('- '))) break;
      const rest = line.text === '-' ? '' : line.text.slice(2).trim();
      i += 1;
      const next = lines[i];
      if (rest === '') out.push(next && next.indent > indent ? parseBlock(next.indent) : null);
      else out.push(parseScalar(rest));
    }
    return out;
  }

  function parseMap(indent: number): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    while (i < lines.length) {
      const line = lines[i] as YLine;
      if (line.indent !== indent) break;
      const match = line.text.match(/^([A-Za-z0-9_.-]+):(?:\s+(.*))?$/);
      if (!match) {
        i += 1;
        continue;
      }
      const key = match[1] as string;
      const rest = (match[2] ?? '').trim();
      i += 1;
      if (rest === '') {
        const next = lines[i];
        out[key] = next && next.indent > indent ? parseBlock(next.indent) : null;
      } else {
        out[key] = parseScalar(rest);
      }
    }
    return out;
  }

  const root = parseBlock(lines[0]?.indent ?? 0);
  return root && typeof root === 'object' && !Array.isArray(root) ? (root as Record<string, unknown>) : {};
}

/** Merge a (possibly partial) parsed domain over a base policy. */
function mergeDomain(base: DomainPolicy, partial: Partial<DomainPolicy> | undefined): DomainPolicy {
  return {
    maxStrikes: partial?.maxStrikes ?? base.maxStrikes,
    requireApprovalAtOrAbove: partial?.requireApprovalAtOrAbove ?? base.requireApprovalAtOrAbove,
    neverAutoRunInProd: partial?.neverAutoRunInProd ?? base.neverAutoRunInProd,
    ttlDays: partial?.ttlDays ?? base.ttlDays,
    allowedActions: partial?.allowedActions ?? [...base.allowedActions],
    blockedActions: partial?.blockedActions ?? [...base.blockedActions],
  };
}

/**
 * Parse and validate policy text. Returns the policy along with any error, so a
 * caller can surface a broken file instead of pretending it loaded.
 */
export function parsePolicy(text: string, path = '<inline>', fallback: Policy = DEFAULT_POLICY): { policy: Policy; error?: string } {
  let raw: unknown;
  try {
    raw = parseYamlSubset(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { policy: { ...fallback, source: 'default', path, error: `policy parse failed: ${message}` }, error: `policy parse failed: ${message}` };
  }

  const parsed = policyFileSchema.safeParse(raw);
  if (!parsed.success) {
    const message = parsed.error.issues.map((issue) => `${issue.path.join('.') || 'policy'}: ${issue.message}`).join('; ');
    return { policy: { ...fallback, source: 'default', path, error: message }, error: message };
  }

  const data = parsed.data;
  const defaults = mergeDomain(DEFAULT_DOMAIN, data.defaults);
  return {
    policy: {
      version: data.version ?? 1,
      source: 'file',
      path,
      defaults,
      domains: {
        sre: mergeDomain(defaults, data.domains?.sre),
        coding: mergeDomain(defaults, data.domains?.coding),
        ci: mergeDomain(defaults, data.domains?.ci),
      },
    },
  };
}

/**
 * Load the active policy from disk, falling back to the auditable default when
 * the file is missing or invalid. The `source` and `error` fields tell the UI
 * exactly which of those happened.
 */
export function loadPolicy(env: NodeJS.ProcessEnv = process.env): Policy {
  const path = env.RELAPSE_POLICY_PATH || resolve(repoRoot, 'relapse.policy.yaml');
  if (!existsSync(path)) return { ...DEFAULT_POLICY, path };
  try {
    const text = readFileSync(path, 'utf8');
    const { policy } = parsePolicy(text, path);
    return policy;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ...DEFAULT_POLICY, path, error: `policy file unreadable: ${message}` };
  }
}

/**
 * Evaluate the policy rules for one proposed action. Returns the first rule that
 * fires, or `null` when the action is unconstrained.
 *
 * Policy only tightens: an action memory would already block, mark stale or
 * escalate is left untouched. The rules, in order:
 *
 *  1. `blockedActions`            — an explicit, always-on ban
 *  2. `allowedActions`            — a non-empty allowlist the action must be in
 *  3. `neverAutoRunInProd`        — production actions need a human, full stop
 *  4. `requireApprovalAtOrAbove`  — blast radius at or above the threshold
 *  5. `maxStrikes`                — too many distinct failures on this version
 */
export function evaluatePolicy(input: PolicyInput, policy: Policy = loadPolicy()): PolicyOutcome | null {
  const rules = policy.domains[input.domain] ?? policy.defaults;

  if (rules.blockedActions.includes(input.action)) {
    return {
      rule: 'blockedActions',
      verdict: 'block',
      requiresApproval: false,
      reason: `Policy blocks "${input.action}" in the ${input.domain} domain. It cannot run on any version.`,
    };
  }

  if (rules.allowedActions.length > 0 && !rules.allowedActions.includes(input.action)) {
    return {
      rule: 'allowedActions',
      verdict: 'block',
      requiresApproval: false,
      reason: `"${input.action}" is not in the ${input.domain} allowlist, so the guard will not clear it.`,
    };
  }

  // Only the tightening rules below, and only when memory would have allowed it.
  if (input.verdict !== 'allow') return null;

  if (rules.neverAutoRunInProd && input.env === 'prod') {
    return {
      rule: 'neverAutoRunInProd',
      verdict: 'escalate',
      requiresApproval: true,
      reason: `Policy never auto-runs actions in production, so "${input.action}" needs a human approval before it runs.`,
    };
  }

  if (input.risk && RISK_ORDER[input.risk] >= RISK_ORDER[rules.requireApprovalAtOrAbove]) {
    return {
      rule: 'requireApprovalAtOrAbove',
      verdict: 'escalate',
      requiresApproval: true,
      reason: `"${input.action}" has a ${input.risk} blast radius, at or above the ${rules.requireApprovalAtOrAbove} threshold for the ${input.domain} domain; human approval required.`,
    };
  }

  if (input.strikes >= rules.maxStrikes) {
    return {
      rule: 'maxStrikes',
      verdict: 'escalate',
      requiresApproval: true,
      reason: `${input.strikes} distinct actions already failed on this version (policy max ${rules.maxStrikes}); human approval required before another attempt.`,
    };
  }

  return null;
}
