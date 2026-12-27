import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DOMAIN,
  DEFAULT_POLICY,
  evaluatePolicy,
  loadPolicy,
  parsePolicy,
  parseYamlSubset,
} from '../src/policy.js';
import type { Policy, PolicyInput } from '../src/policy.js';
import type { GuardDomain, Risk } from '../src/types.js';

/**
 * Policy as code: the file, the parser, and every rule. The contract under test
 * is that policy only ever *tightens* a verdict — a rule can turn an allow into
 * an escalate or a block, and can never turn a block back into an allow.
 */

const SAMPLE = `
version: 1
defaults:
  maxStrikes: 4
  requireApprovalAtOrAbove: medium
  neverAutoRunInProd: false
  ttlDays: 10
  allowedActions: []
  blockedActions: [drop_table, restart_everything]
domains:
  sre:
    maxStrikes: 2
  coding:
    neverAutoRunInProd: true
`;

const withDomain = (domain: GuardDomain, override: Partial<typeof DEFAULT_DOMAIN>): Policy => ({
  ...DEFAULT_POLICY,
  domains: { ...DEFAULT_POLICY.domains, [domain]: { ...DEFAULT_DOMAIN, ...override } },
});

const input = (override: Partial<PolicyInput> = {}): PolicyInput => ({
  domain: 'sre',
  action: 'raise_pool_size',
  env: 'nonprod',
  risk: 'low',
  verdict: 'allow',
  strikes: 0,
  ...override,
});

describe('policy YAML subset parser', () => {
  it('parses nested mappings, inline lists and `- item` lists', () => {
    const parsed = parseYamlSubset(`${SAMPLE}\nactions:\n  - alpha\n  - beta\n`);
    expect(parsed.version).toBe(1);
    expect(parsed.defaults).toMatchObject({
      maxStrikes: 4,
      requireApprovalAtOrAbove: 'medium',
      neverAutoRunInProd: false,
      ttlDays: 10,
      blockedActions: ['drop_table', 'restart_everything'],
    });
    expect(parsed.domains).toEqual({ sre: { maxStrikes: 2 }, coding: { neverAutoRunInProd: true } });
    expect(parsed.actions).toEqual(['alpha', 'beta']);
  });

  it('ignores comments and blank lines', () => {
    const parsed = parseYamlSubset('# a comment\nversion: 3\n\n  # indented comment\nttl: 5\n');
    expect(parsed).toEqual({ version: 3, ttl: 5 });
  });
});

describe('policy validation', () => {
  it('merges a partial file over the auditable defaults', () => {
    const { policy, error } = parsePolicy(SAMPLE, 'test.yaml');
    expect(error).toBeUndefined();
    expect(policy.source).toBe('file');
    expect(policy.path).toBe('test.yaml');
    expect(policy.defaults.maxStrikes).toBe(4);
    expect(policy.defaults.blockedActions).toEqual(['drop_table', 'restart_everything']);
    // sre overrides strikes only; everything else is inherited from defaults.
    expect(policy.domains.sre.maxStrikes).toBe(2);
    expect(policy.domains.sre.requireApprovalAtOrAbove).toBe('medium');
    expect(policy.domains.sre.blockedActions).toEqual(['drop_table', 'restart_everything']);
    expect(policy.domains.coding.neverAutoRunInProd).toBe(true);
    expect(policy.domains.ci.maxStrikes).toBe(4);
  });

  it('falls back to the default and reports the error when a value is invalid', () => {
    const { policy, error } = parsePolicy('version: 1\ndefaults:\n  maxStrikes: not-a-number\n', 'bad.yaml');
    expect(error).toMatch(/maxStrikes/i);
    expect(policy.source).toBe('default');
    expect(policy.error).toMatch(/maxStrikes/i);
    expect(policy.domains.sre.maxStrikes).toBe(DEFAULT_DOMAIN.maxStrikes);
  });

  it('rejects an out-of-range version', () => {
    const { policy, error } = parsePolicy('version: 999\n', 'bad.yaml');
    expect(error).toBeTruthy();
    expect(policy.source).toBe('default');
  });

  it('loads the shipped policy file from the repository root', () => {
    const policy = loadPolicy({} as NodeJS.ProcessEnv);
    expect(policy.source).toBe('file');
    expect(policy.domains.sre.neverAutoRunInProd).toBe(true);
    expect(policy.domains.coding.neverAutoRunInProd).toBe(false);
    expect(policy.domains.ci.ttlDays).toBe(14);
  });

  it('uses the default policy when the configured file is missing', () => {
    const policy = loadPolicy({ RELAPSE_POLICY_PATH: 'd:/definitely/not/here.yaml' } as NodeJS.ProcessEnv);
    expect(policy.source).toBe('default');
    expect(policy.path).toBe('d:/definitely/not/here.yaml');
  });
});

describe('policy rules only tighten a verdict', () => {
  it('blocks an action on the blockedActions list', () => {
    const outcome = evaluatePolicy(input(), withDomain('sre', { blockedActions: ['raise_pool_size'] }));
    expect(outcome?.rule).toBe('blockedActions');
    expect(outcome?.verdict).toBe('block');
    expect(outcome?.requiresApproval).toBe(false);
  });

  it('blocks anything outside a non-empty allowlist', () => {
    const policy = withDomain('sre', { allowedActions: ['restart_pods'] });
    expect(evaluatePolicy(input({ action: 'raise_pool_size' }), policy)?.rule).toBe('allowedActions');
    expect(evaluatePolicy(input({ action: 'restart_pods' }), policy)).toBeNull();
  });

  it('never auto-runs in production when the policy forbids it', () => {
    const policy = withDomain('sre', { neverAutoRunInProd: true });
    const prod = evaluatePolicy(input({ env: 'prod' }), policy);
    expect(prod?.rule).toBe('neverAutoRunInProd');
    expect(prod?.verdict).toBe('escalate');
    expect(prod?.requiresApproval).toBe(true);
    expect(evaluatePolicy(input({ env: 'nonprod' }), policy)).toBeNull();
  });

  it('requires approval at or above the configured blast radius', () => {
    const policy = withDomain('sre', { requireApprovalAtOrAbove: 'high' });
    expect(evaluatePolicy(input({ risk: 'high' }), policy)?.rule).toBe('requireApprovalAtOrAbove');
    expect(evaluatePolicy(input({ risk: 'medium' }), policy)).toBeNull();
    expect(evaluatePolicy(input({ risk: 'low' }), policy)).toBeNull();
  });

  it('requires approval once the strike count reaches the domain maximum', () => {
    const policy = withDomain('sre', { maxStrikes: 3 });
    const outcome = evaluatePolicy(input({ strikes: 3 }), policy);
    expect(outcome?.rule).toBe('maxStrikes');
    expect(outcome?.verdict).toBe('escalate');
    expect(evaluatePolicy(input({ strikes: 2 }), policy)).toBeNull();
  });

  it('leaves a verdict memory already constrained untouched', () => {
    const prod: PolicyInput = input({ env: 'prod', risk: 'high', strikes: 9 });
    expect(evaluatePolicy({ ...prod, verdict: 'block' })).toBeNull();
    expect(evaluatePolicy({ ...prod, verdict: 'stale' })).toBeNull();
    expect(evaluatePolicy({ ...prod, verdict: 'escalate' })).toBeNull();
  });

  it('applies the domain-specific threshold, not the default', () => {
    const policy: Policy = {
      ...DEFAULT_POLICY,
      domains: {
        ...DEFAULT_POLICY.domains,
        coding: { ...DEFAULT_DOMAIN, requireApprovalAtOrAbove: 'medium' as Risk, neverAutoRunInProd: false },
      },
    };
    expect(evaluatePolicy(input({ domain: 'coding', risk: 'medium' }), policy)?.rule).toBe('requireApprovalAtOrAbove');
    // The same action in a stricter domain that inherits the default would pass.
    expect(evaluatePolicy(input({ domain: 'sre', risk: 'medium' }), policy)).toBeNull();
  });
});
