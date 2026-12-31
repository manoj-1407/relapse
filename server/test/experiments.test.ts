import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadExperiment } from '../src/experiments.js';

const dirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'relapse-experiments-'));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function writeReport(dir: string, name: string, generatedAt: string) {
  writeFileSync(join(dir, name), JSON.stringify({ generatedAt, arms: { stateless: {}, relapse: {} }, checks: [], passed: true }));
}

describe('recorded experiment reports', () => {
  it('picks the newest date and prefers the live run on that date', () => {
    const dir = tempDir();
    writeReport(dir, 'checkout-demo-2026-12-30-live.json', 'old');
    writeReport(dir, 'checkout-demo-2026-12-31-local.json', 'local');
    writeReport(dir, 'checkout-demo-2026-12-31-live.json', 'live');
    writeReport(dir, 'payment-demo-2026-12-31-live.json', 'payment');
    const chosen = loadExperiment('checkout', dir);
    expect(chosen?.file).toBe('checkout-demo-2026-12-31-live.json');
    expect(chosen?.generatedAt).toBe('live');
  });

  it('falls back to a local run when no live run exists', () => {
    const dir = tempDir();
    writeReport(dir, 'payment-demo-2026-12-31-local.json', 'local');
    expect(loadExperiment('payment', dir)?.file).toBe('payment-demo-2026-12-31-local.json');
  });

  it('returns null for a missing or malformed report', () => {
    const dir = tempDir();
    expect(loadExperiment('checkout', dir)).toBeNull();
    writeFileSync(join(dir, 'payment-demo-2026-12-31-live.json'), '{"arms": "not-an-object"}');
    expect(loadExperiment('payment', dir)).toBeNull();
  });
});
