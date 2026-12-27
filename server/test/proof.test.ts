import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Context } from '../src/context.js';
import { OfflineMemory } from '../src/memory.js';
import { cheapProof, runProof } from '../src/proof.js';
import { buildServer } from '../src/server.js';

describe('live proof (unit)', () => {
  it('reports the offline mirror as offline rather than pretending it is Hindsight', async () => {
    const result = await cheapProof(new OfflineMemory(), 'proof-bank');
    expect(result.mode).toBe('offline');
    expect(result.probe).toBeNull();
  });

  it('runProof fails the capability step on the offline mirror but exercises the rest', async () => {
    const report = await runProof(new OfflineMemory(), 'proof-bank');
    expect(report.backend).toBe('offline');
    expect(report.steps).toHaveLength(7);
    // getVersion().features must fail: there is no live Hindsight to probe.
    expect(report.steps[0]?.name).toBe('getVersion().features');
    expect(report.steps[0]?.ok).toBe(false);
    // The write path still runs against the mirror, so the later steps pass.
    expect(report.steps.find((step) => step.name === 'recall')?.ok).toBe(true);
    expect(report.steps.find((step) => step.name === 'reflect')?.ok).toBe(true);
    expect(report.failed).toBe(1);
  });
});

describe('GET /api/proof', () => {
  let app: Awaited<ReturnType<typeof buildServer>>;

  beforeAll(async () => {
    app = await buildServer(new Context());
  });

  afterAll(async () => {
    await app.close();
  });

  it('is public and reports the configured backend honestly', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/proof' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { mode: string; bank: string; probe: unknown };
    expect(['hindsight', 'offline']).toContain(body.mode);
    expect(typeof body.bank).toBe('string');
    // Without a live key the probe is null; with one it carries counts. Either way it must not lie.
    if (body.mode === 'offline') expect(body.probe).toBeNull();
  });
});
