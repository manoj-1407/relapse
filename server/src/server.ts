import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ACTIONS, SERVICES, SIGNATURES, VERSIONS } from './catalog.js';
import { config } from './config.js';
import type { Context } from './context.js';
import { runIncident, runScenario } from './engine.js';
import { buildGraph } from './graph.js';
import type { LedgerRow } from './ledger.js';
import { memoryMode } from './memory.js';
import { SCENARIOS, scenarioById } from './scenarios.js';
import type { IncidentSpec } from './scenarios.js';

const here = dirname(fileURLToPath(import.meta.url));
const webDist = resolve(here, '..', '..', 'web', 'dist');

interface IncidentBody {
  serviceId?: string;
  signatureId?: string;
  version?: string;
}

function parseSpec(body: IncidentBody | undefined): IncidentSpec | null {
  if (!body?.serviceId || !body?.signatureId || !body?.version) return null;
  const service = SERVICES.find((s) => s.id === body.serviceId);
  if (!service || !service.signatures.includes(body.signatureId)) return null;
  if (!SIGNATURES.some((s) => s.id === body.signatureId)) return null;
  if (!VERSIONS.includes(body.version as (typeof VERSIONS)[number])) return null;
  return { serviceId: body.serviceId, signatureId: body.signatureId, version: body.version };
}

export async function buildServer(ctx: Context): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, bodyLimit: 64 * 1024, trustProxy: process.env.TRUST_PROXY === '1' });
  const requests = new Map<string, number[]>();
  app.addHook('onClose', async () => {
    await ctx.database?.close();
  });
  app.addHook('onRequest', async (request, reply) => {
    if (request.method !== 'POST' || !request.url.startsWith('/api/')) return;
    const now = Date.now();
    const key = request.ip;
    const recent = (requests.get(key) ?? []).filter((timestamp) => now - timestamp < 60_000);
    if (recent.length >= 30) {
      reply.header('retry-after', '60');
      return reply.code(429).send({ error: 'rate limit exceeded; retry in one minute' });
    }
    recent.push(now);
    requests.set(key, recent);
    if (requests.size > 5000) {
      for (const [ip, timestamps] of requests) if (!timestamps.some((timestamp) => now - timestamp < 60_000)) requests.delete(ip);
    }
  });

  const offline = !config.memoryOnline && !config.llmOnline;

  app.get('/api/ready', async (_req, reply) => {
    if (config.database.url && !ctx.database?.ready) {
      return reply.code(503).send({ ready: false, database: false });
    }
    return { ready: true, database: ctx.database?.ready ?? false };
  });

  app.get('/api/health', async () => ({ ok: true, uptime: process.uptime(), database: ctx.database?.ready ?? false }));

  app.get('/api/ready', async (_req, reply) => {
    if (config.database.url && !ctx.database?.ready) return reply.code(503).send({ ready: false, database: false });
    return { ready: true, database: ctx.database?.ready ?? false };
  });

  app.get('/api/version', async () => ({
    commit: process.env.RENDER_GIT_COMMIT ?? process.env.GITHUB_SHA ?? 'unknown',
    service: process.env.RENDER_SERVICE_NAME ?? 'relapse',
  }));

  app.get('/api/config', async () => ({
    memoryMode: memoryMode(),
    memoryOnline: config.memoryOnline,
    llmOnline: config.llmOnline,
    offline,
    model: config.llmOnline ? config.llm.model : 'offline-heuristic',
    baseUrl: config.hindsight.baseUrl,
    bank: ctx.bank,
    ledgerSize: ctx.ledger.size,
    versions: VERSIONS,
    forcedOffline: config.forcedOffline,
    database: { configured: Boolean(config.database.url), online: ctx.database?.ready ?? false, error: ctx.database?.error ?? null },
  }));

  app.get('/api/catalog', async () => ({ services: SERVICES, actions: ACTIONS, signatures: SIGNATURES, versions: VERSIONS }));

  app.get('/api/scenarios', async () => SCENARIOS.map((s) => ({ id: s.id, name: s.name, tagline: s.tagline, story: s.story, size: s.timeline.length })));

  // ── Fire a single incident: the stateless agent vs the memory agent. ─────────
  app.post('/api/incident', async (req, reply) => {
    const spec = parseSpec(req.body as IncidentBody);
    if (!spec) return reply.code(422).send({ error: 'unknown service, signature, or version' });

    const offRuntime = { agent: ctx.agent, failed: new Set<string>(), index: ctx.session.index + 1 };
    const off = await runIncident(offRuntime, spec, false);

    const onRuntime = { agent: ctx.agent, failed: ctx.session.failed, index: ctx.session.index + 1 };
    const on = await runIncident(onRuntime, spec, true);

    ctx.session.index += 1;
    ctx.session.add(on);
    if (ctx.database?.ready) await ctx.database.persistSession({ results: ctx.session.results, metrics: ctx.session.metrics, failedActions: [...ctx.session.failed], index: ctx.session.index });

    return { off, on, metrics: ctx.session.metrics, memoryMode: memoryMode() };
  });

  // ── Same, streamed as Server-Sent Events so the UI can skeleton-load. ────────
  app.post('/api/incident/stream', async (req, reply) => {
    const spec = parseSpec(req.body as IncidentBody);
    if (!spec) return reply.code(422).send({ error: 'unknown service, signature, or version' });

    const res = reply.raw;
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

    try {
      send('stage', { stage: 'ingest', label: 'Reading the incident' });

      const offRuntime = { agent: ctx.agent, failed: new Set<string>(), index: ctx.session.index + 1 };
      send('stage', { stage: 'stateless', label: 'Stateless agent deciding' });
      const off = await runIncident(offRuntime, spec, false);
      send('off', off);

      send('stage', { stage: 'recall', label: 'Recalling from Hindsight memory' });
      const onRuntime = { agent: ctx.agent, failed: ctx.session.failed, index: ctx.session.index + 1 };
      const on = await runIncident(onRuntime, spec, true);
      send('on', on);

      ctx.session.index += 1;
      ctx.session.add(on);
      if (ctx.database?.ready) await ctx.database.persistSession({ results: ctx.session.results, metrics: ctx.session.metrics, failedActions: [...ctx.session.failed], index: ctx.session.index });
      send('done', { metrics: ctx.session.metrics });
    } catch (err) {
      send('error', { message: err instanceof Error ? err.message : String(err) });
    } finally {
      res.end();
    }
    return reply;
  });

  // ── Teach a postmortem note. ────────────────────────────────────────────────
  app.post('/api/postmortem', async (req, reply) => {
    const body = req.body as { serviceId?: unknown; text?: unknown };
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    if (text.length < 8 || text.length > 4000) return reply.code(422).send({ error: 'note must be between 8 and 4000 characters' });
    if (typeof body?.serviceId !== 'string' || !SERVICES.some((s) => s.id === body.serviceId)) return reply.code(422).send({ error: 'unknown service' });
    const serviceId = body.serviceId;
    await ctx.agent.teach(serviceId, text);
    return { ok: true, serviceId };
  });

  // ── Reflect: what has on-call learned? ──────────────────────────────────────
  app.get('/api/lessons', async (_req, reply) => {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const reflection = ctx.agent.lessons();
      const result = await Promise.race([
        reflection,
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error('Reflection exceeded the 12-second interactive limit. Retry or inspect retained memories directly.')), 12_000);
        }),
      ]);
      return { ...result, memoryMode: memoryMode() };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const timedOut = message.includes('12-second interactive limit');
      return reply.code(timedOut ? 504 : 503).send({ text: '', basedOn: [], error: message, memoryMode: memoryMode() });
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  });

  // ── Inspect memory. ─────────────────────────────────────────────────────────
  app.get('/api/memory', async () => {
    let memories: unknown[] = [];
    let error: string | undefined;
    try {
      memories = await ctx.memory.list(ctx.bank, 100);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
    return { mode: memoryMode(), bank: ctx.bank, ledger: ctx.ledger.all(), memories, error };
  });

  app.get('/api/graph', async () => {
    let persisted: LedgerRow[] = [];
    try {
      const memories = await ctx.memory.list(ctx.bank, 200);
      persisted = memories
        .filter((row) => row.kind === 'outcome' && row.serviceId && row.signatureId && row.version && row.action && row.outcome)
        .map((row, index) => ({
          id: `hindsight_${index}`,
          serviceId: row.serviceId as string,
          signatureId: row.signatureId as string,
          version: row.version as string,
          action: row.action as string,
          outcome: row.outcome as 'worked' | 'failed',
          at: row.at ?? '',
        }));
    } catch {
      persisted = [];
    }

    const rows = new Map<string, LedgerRow>();
    for (const row of [...persisted, ...ctx.ledger.all()]) {
      const key = [row.serviceId, row.signatureId, row.version, row.action, row.outcome, row.at].join(':');
      rows.set(key, row);
    }
    return buildGraph([...rows.values()]);
  });

  app.get('/api/session', async () => ({ results: ctx.session.results, metrics: ctx.session.metrics }));

  // ── Run a full scripted scenario (fresh memory bank each run). ───────────────
  app.post('/api/scenario', async (req, reply) => {
    const body = req.body as { id?: string };
    const scenario = scenarioById(body?.id ?? '');
    if (!scenario) return reply.code(422).send({ error: 'unknown scenario' });
    return runScenario({ memory: ctx.memory, baseBank: ctx.bank }, scenario);
  });

  app.post('/api/reset', async () => {
    ctx.reset();
    if (ctx.database?.ready) await ctx.database.persistSession({ results: ctx.session.results, metrics: ctx.session.metrics, failedActions: [...ctx.session.failed], index: ctx.session.index });
    return { ok: true, bank: ctx.bank };
  });

  // ── Serve the built SPA in production. ──────────────────────────────────────
  if (existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist, wildcard: false });
    app.setNotFoundHandler((req: { url: string }, reply: FastifyReply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'not found' });
      return reply.sendFile('index.html');
    });
  }

  return app;
}
