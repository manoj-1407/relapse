import type { MemoryBackend, MemoryProbe } from './memory.js';

export interface ProofStep {
  name: string;
  ok: boolean;
  detail: string;
  latencyMs: number;
}

export interface ProofReport {
  backend: 'hindsight' | 'offline';
  bank: string;
  at: string;
  apiVersion: string;
  features: string[];
  passed: number;
  failed: number;
  steps: ProofStep[];
}

const now = (): number => Number(process.hrtime.bigint() / 1_000_000n);

/** Run one labelled step, capturing latency and never throwing into the caller. */
async function step(steps: ProofStep[], name: string, run: () => Promise<string>): Promise<boolean> {
  const start = now();
  try {
    const detail = await run();
    steps.push({ name, ok: true, detail, latencyMs: now() - start });
    return true;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    steps.push({ name, ok: false, detail, latencyMs: now() - start });
    return false;
  }
}

/** Cheap, read-only server-side proof: capability + counts, safe to call on every page load. */
export async function cheapProof(memory: MemoryBackend, bank: string): Promise<{ mode: 'hindsight' | 'offline'; bank: string; at: string; probe: MemoryProbe | null }> {
  const probe = await memory.probe(bank);
  const at = new Date().toISOString();
  if (!probe) return { mode: 'offline', bank, at, probe: null };
  return { mode: 'hindsight', bank, at, probe };
}

/**
 * Full live proof. Writes into an isolated bank so it never pollutes real evidence,
 * runs retain -> recall -> reflect -> directives -> mental models -> observations,
 * and reports PASS/FAIL per step with latency. Callers must refuse to run this
 * against the offline mirror: this is the artifact that proves live Hindsight.
 */
export async function runProof(memory: MemoryBackend, bank: string): Promise<ProofReport> {
  const steps: ProofStep[] = [];
  let apiVersion = 'unknown';
  let features: string[] = [];

  const scope = `proof:${bank}`;
  const records: { action: string; outcome: 'worked' | 'failed' }[] = [
    { action: 'restart_pods', outcome: 'worked' },
    { action: 'raise_pool_size', outcome: 'worked' },
    { action: 'bump_max_connections', outcome: 'failed' },
    { action: 'scale_replicas', outcome: 'worked' },
    { action: 'rollback_deploy', outcome: 'failed' },
    { action: 'drain_node', outcome: 'worked' },
  ];

  await step(steps, 'getVersion().features', async () => {
    const probe = await memory.probe(bank);
    if (!probe) throw new Error('backend is the offline mirror — no live Hindsight to probe');
    apiVersion = probe.apiVersion;
    features = probe.features;
    return `api_version=${probe.apiVersion} · features=[${probe.features.join(', ') || 'none'}]`;
  });

  await step(steps, `createBank + retain ${records.length} outcomes`, async () => {
    await memory.ensureBank(bank);
    for (const record of records) {
      await memory.retain(
        bank,
        `On proof-service v1, for 'proof-signature', the action ${record.action} ${record.outcome}.`,
        {
          context: `relapse live proof (${scope})`,
          tags: ['kind:outcome', 'service:proof-service', 'sig:proof-signature', 'version:v1', `action:${record.action}`, `outcome:${record.outcome}`],
          metadata: { kind: 'outcome', service: 'proof-service', signature: 'proof-signature', version: 'v1', action: record.action, outcome: record.outcome, at: new Date().toISOString() },
        },
      );
    }
    return `retained ${records.length} outcomes`;
  });

  await step(steps, 'recall', async () => {
    const rows = await memory.recall(bank, 'which remediation actions worked or failed for proof-signature', {
      tags: ['service:proof-service', 'sig:proof-signature'],
      limit: 12,
    });
    if (!rows.length) throw new Error('recall returned no rows for the retained outcomes');
    return `${rows.length} memory row(s) recalled`;
  });

  await step(steps, 'reflect', async () => {
    const result = await memory.reflect(bank, 'Summarise which actions work and which fail.', 'live proof');
    if (!result.text.trim()) throw new Error('reflect returned empty text');
    return result.text.replace(/\s+/g, ' ').slice(0, 160);
  });

  await step(steps, 'listDirectives', async () => {
    const directives = await memory.directives(bank);
    return `${directives.length} directive(s)`;
  });

  await step(steps, 'listMentalModels', async () => {
    const models = await memory.mentalModels(bank);
    return `${models.length} mental model(s)`;
  });

  await step(steps, 'count consolidated observations', async () => {
    const beliefs = await memory.observations(bank, ['service:proof-service', 'sig:proof-signature'], 50);
    return `${beliefs.length} consolidated observation(s)`;
  });

  const passed = steps.filter((entry) => entry.ok).length;
  return {
    backend: memory.kind,
    bank,
    at: new Date().toISOString(),
    apiVersion,
    features,
    passed,
    failed: steps.length - passed,
    steps,
  };
}
