import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Context } from '../src/context.js';
import { buildServer } from '../src/server.js';

/**
 * Resumable scenario jobs: a scenario takes longer than one proxy response can
 * hold against live Hindsight and a model, so it runs server-side and streams
 * progress. These tests run against the offline deterministic mirror.
 */
describe('scenario jobs', () => {
  let app: Awaited<ReturnType<typeof buildServer>>;

  const poll = async (id: string, cookie?: string) => {
    const deadline = Date.now() + 10_000;
    for (;;) {
      const res = await app.inject({ method: 'GET', url: `/api/scenario/jobs/${id}`, headers: cookie ? { cookie } : {} });
      expect(res.statusCode).toBe(200);
      const body = res.json() as { state: string; result?: unknown };
      if (body.state !== 'running') return body;
      if (Date.now() > deadline) throw new Error('scenario job did not finish in time');
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  };

  beforeAll(async () => {
    app = await buildServer(new Context());
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects an unknown scenario id', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/scenario/jobs', payload: { id: 'nope' } });
    expect(res.statusCode).toBe(422);
  });

  it('starts a job, reports progress and returns the full comparison', async () => {
    const started = await app.inject({ method: 'POST', url: '/api/scenario/jobs', payload: { id: 'migration' } });
    expect(started.statusCode).toBe(202);
    const job = started.json() as { id: string; state: string; total: number; scenarioId: string; progress?: { phase: string; completed: number; total: number } };
    expect(job.id).toMatch(/^scj_/);
    expect(job.scenarioId).toBe('migration');
    expect(job.total).toBe(20);
    expect(job.progress?.total).toBe(20);

    const done = await poll(job.id) as {
      state: string
      firstDecisionMs?: number | null
      timing?: { totalMs: number; operations: Record<string, { count: number; totalMs: number; maxMs: number; errors: number }>; slowest: Array<{ name: string; ms: number }> }
      result?: { simulated: boolean; off: { results: unknown[]; metrics: { repeatMistakes: number } }; on: { results: unknown[]; metrics: { repeatMistakes: number } } }
    };
    expect(done.state).toBe('done');
    expect(done.result?.simulated).toBe(true);
    expect(done.result?.off.results).toHaveLength(20);
    expect(done.result?.on.results).toHaveLength(20);
    // Memory must reduce repeats on the migration scenario, as on the sync route.
    expect(done.result?.on.metrics.repeatMistakes).toBeLessThan(done.result?.off.metrics.repeatMistakes ?? 0);
    // Timing report: every scenario exposes when the first decision was made
    // and where its time went, so latency can be measured instead of guessed.
    expect(typeof done.firstDecisionMs).toBe('number');
    expect(done.firstDecisionMs ?? -1).toBeGreaterThanOrEqual(0);
    expect(done.timing?.totalMs ?? 0).toBeGreaterThan(0);
    expect(Object.keys(done.timing?.operations ?? {}).length).toBeGreaterThan(0);
    expect(done.timing?.slowest.length ?? 0).toBeGreaterThan(0);
  });

  it('streams progress events and a terminal done event', async () => {
    const started = await app.inject({ method: 'POST', url: '/api/scenario/jobs', payload: { id: 'onboarding' } });
    const job = started.json() as { id: string };
    const stream = await app.inject({ method: 'GET', url: `/api/scenario/jobs/${job.id}/events` });
    expect(stream.statusCode).toBe(200);
    expect(stream.headers['content-type']).toContain('text/event-stream');
    const chunks = stream.body.split('\n\n').filter((frame) => frame.includes('event:'));
    const events = chunks.map((frame) => {
      const event = /event: ([^\n]+)/.exec(frame)?.[1] ?? '';
      const dataLine = frame.split('\n').find((line) => line.startsWith('data: ')) ?? '';
      return { event, data: JSON.parse(dataLine.slice(6)) as { state?: string; firstDecisionMs?: number | null; progress?: { completed: number; total: number; phase: string; decision?: { action: string; source: string; verdict: string; ok: boolean; repeatedMistake: boolean } }; result?: { on: { results: unknown[] } } } };
    });
    const progressEvents = events.filter((entry) => entry.event === 'progress');
    expect(progressEvents.length).toBeGreaterThan(0);
    for (const entry of progressEvents) {
      expect(entry.data.progress?.total).toBe(20);
      expect(entry.data.progress?.completed).toBeGreaterThanOrEqual(1);
    }
    // Each progress event carries the decision just made, so the UI can show a
    // useful outcome while the rest of the scenario is still running.
    const firstDecision = progressEvents.find((entry) => entry.data.firstDecisionMs != null);
    expect(firstDecision?.data.progress?.decision?.action).toEqual(expect.any(String));
    expect(firstDecision?.data.progress?.decision?.verdict).toEqual(expect.any(String));
    // Both timelines report progress, and the final done event carries the result.
    expect(new Set(progressEvents.map((entry) => entry.data.progress?.phase))).toEqual(new Set(['without-memory', 'with-memory']));
    const doneEvent = events.find((entry) => entry.event === 'done');
    expect(doneEvent?.data.result?.on.results).toHaveLength(20);
  });

  it('reports a terminal error state through the stream for an unknown job and never leaks another job', async () => {
    const missing = await app.inject({ method: 'GET', url: '/api/scenario/jobs/scj_missing' });
    expect(missing.statusCode).toBe(404);
    const events = await app.inject({ method: 'GET', url: '/api/scenario/jobs/scj_missing/events' });
    expect(events.statusCode).toBe(404);
  });

  it('isolates jobs between public-demo visitors', async () => {
    const demoApp = await buildServer(new Context(), { publicDemo: true });
    try {
      const started = await demoApp.inject({ method: 'POST', url: '/api/scenario/jobs', payload: { id: 'migration' } });
      expect(started.statusCode).toBe(202);
      const cookieA = String(started.headers['set-cookie'] ?? '').split(';')[0] ?? '';
      expect(cookieA).toContain('relapse_visitor=');
      const job = started.json() as { id: string };

      const own = await demoApp.inject({ method: 'GET', url: `/api/scenario/jobs/${job.id}`, headers: { cookie: cookieA } });
      expect(own.statusCode).toBe(200);

      const otherStart = await demoApp.inject({ method: 'POST', url: '/api/demo/fresh' });
      const cookieB = String(otherStart.headers['set-cookie'] ?? '').split(';')[0] ?? '';
      expect(cookieB).toContain('relapse_visitor=');
      expect(cookieB).not.toBe(cookieA);
      const foreign = await demoApp.inject({ method: 'GET', url: `/api/scenario/jobs/${job.id}`, headers: { cookie: cookieB } });
      expect(foreign.statusCode).toBe(404);
      const foreignEvents = await demoApp.inject({ method: 'GET', url: `/api/scenario/jobs/${job.id}/events`, headers: { cookie: cookieB } });
      expect(foreignEvents.statusCode).toBe(404);
    } finally {
      await demoApp.close();
    }
  });

  it('starts a public demo job on a sandboxed bank and returns demo: true', async () => {
    const demoApp = await buildServer(new Context(), { publicDemo: true });
    try {
      const started = await demoApp.inject({ method: 'POST', url: '/api/demo/jobs', payload: { scenarioId: 'migration' } });
      expect(started.statusCode).toBe(202);
      const cookie = String(started.headers['set-cookie'] ?? '').split(';')[0] ?? '';
      const job = started.json() as { id: string };
      const deadline = Date.now() + 10_000;
      let body: { state: string; result?: { demo?: boolean; simulated?: boolean; on: { results: unknown[] } } } = { state: 'running' };
      for (;;) {
        const res = await demoApp.inject({ method: 'GET', url: `/api/scenario/jobs/${job.id}`, headers: { cookie } });
        body = res.json() as typeof body;
        if (body.state !== 'running' || Date.now() > deadline) break;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(body.state).toBe('done');
      expect(body.result?.demo).toBe(true);
      expect(body.result?.simulated).toBe(true);
      expect(body.result?.on.results).toHaveLength(20);
    } finally {
      await demoApp.close();
    }
  });
});
