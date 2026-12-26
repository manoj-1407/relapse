import fastifyStatic from '@fastify/static';
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ACTIONS, SERVICES, SIGNATURES, VERSIONS } from './catalog.js';
import { config } from './config.js';
import { Context } from './context.js';
import { runIncident, runScenario } from './engine.js';
import { buildGraph } from './graph.js';
import type { LedgerRow } from './ledger.js';
import { memoryMode } from './memory.js';
import { runRedTeam } from './redteam.js';
import { SCENARIOS, scenarioById } from './scenarios.js';
import type { IncidentSpec } from './scenarios.js';

const here = dirname(fileURLToPath(import.meta.url));
const webDist = resolve(here, '..', '..', 'web', 'dist');

interface IncidentBody {
  serviceId?: string;
  signatureId?: string;
  version?: string;
}

function cookieValue(header: string | undefined, name: string): string | null {
  const item = header?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  if (!item) return null;
  try { return decodeURIComponent(item.slice(name.length + 1)); } catch { return null; }
}

function signToken(subject: string): string {
  const payload = Buffer.from(JSON.stringify({ sub: subject, exp: Math.floor(Date.now() / 1000) + 60 * 60 * 8 })).toString('base64url');
  const signature = createHmac('sha256', config.auth.secret).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

function validToken(token: string | null): boolean {
  if (!token || !config.auth.enabled) return false;
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return false;
  const expected = createHmac('sha256', config.auth.secret).update(payload).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(signature, 'base64url');
  } catch {
    return false;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return false;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { sub?: string; exp?: number };
    return claims.sub === config.auth.email && typeof claims.exp === 'number' && claims.exp > Date.now() / 1000;
  } catch {
    return false;
  }
}

function isAuthenticated(request: { headers: { cookie?: string } }): boolean {
  return validToken(cookieValue(request.headers.cookie, 'relapse_session'));
}

function parseSpec(body: IncidentBody | undefined): IncidentSpec | null {
  if (!body?.serviceId || !body?.signatureId || !body?.version) return null;
  const service = SERVICES.find((s) => s.id === body.serviceId);
  if (!service || !service.signatures.includes(body.signatureId)) return null;
  if (!SIGNATURES.some((s) => s.id === body.signatureId)) return null;
  if (!VERSIONS.includes(body.version as (typeof VERSIONS)[number])) return null;
  return { serviceId: body.serviceId, signatureId: body.signatureId, version: body.version };
}

const SANDBOX_LIMIT = 300;

export async function buildServer(root: Context, options: { publicDemo?: boolean } = {}): Promise<FastifyInstance> {
  const publicDemo = options.publicDemo ?? config.publicDemo;
  const scope = new AsyncLocalStorage<Context>();
  const sandboxes = new Map<string, Context>();
  const ctx = new Proxy(root, {
    get(_target, prop) {
      const active = scope.getStore() ?? root;
      const value = Reflect.get(active, prop, active);
      return typeof value === 'function' ? value.bind(active) : value;
    },
  });
  const app = Fastify({ logger: false, bodyLimit: 64 * 1024, trustProxy: process.env.TRUST_PROXY === '1' });
  const requests = new Map<string, number[]>();
  const scenarioRequests = new Map<string, number[]>();
  const loginAttempts = new Map<string, number[]>();
  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('cache-control', 'no-store');
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'strict-origin-when-cross-origin');
    reply.header('x-frame-options', 'DENY');
    reply.header('permissions-policy', 'camera=(), microphone=(), geolocation=()');
    reply.header('cross-origin-resource-policy', 'same-origin');
    return payload;
  });
  app.addHook('onClose', async () => {
    await root.database?.close();
  });
  app.addHook('onRequest', async (request, reply) => {
    if (!request.url.startsWith('/api/')) return;
    if (request.method === 'POST') {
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
    }

    const path = request.url.split('?')[0] ?? '';
    const protectedPaths = new Set([
      '/api/incident', '/api/incident/stream', '/api/postmortem', '/api/reset',
      '/api/memory', '/api/graph', '/api/session', '/api/lessons',
      '/api/trust', '/api/directives', '/api/mental-models', '/api/redteam',
    ]);
    if (protectedPaths.has(path)) {
      const origin = request.headers.origin;
      if (origin) {
        try {
          if (new URL(origin).host !== request.headers.host) return reply.code(403).send({ error: 'cross-origin request denied' });
        } catch {
          return reply.code(403).send({ error: 'invalid request origin' });
        }
      }
      if (!publicDemo && (!config.auth.enabled || !isAuthenticated(request))) {
        return reply.code(config.auth.enabled ? 401 : 503).send({ error: config.auth.enabled ? 'operator authentication required' : 'operator authentication is not configured; this endpoint is disabled' });
      }
    }
  });

  app.addHook('onRequest', (request, reply, done) => {
    if (!publicDemo || !(request.url.split('?')[0] ?? '').startsWith('/api/') || isAuthenticated(request)) return scope.run(root, done);
    let visitor = cookieValue(request.headers.cookie, 'relapse_visitor');
    if (!/^[a-f0-9]{24}$/.test(visitor ?? '')) {
      visitor = randomBytes(12).toString('hex');
      reply.header('set-cookie', `relapse_visitor=${visitor}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${process.env.TRUST_PROXY === '1' ? '; Secure' : ''}`);
    }
    let sandbox = sandboxes.get(visitor as string);
    if (sandbox) sandboxes.delete(visitor as string);
    else sandbox = new Context({ sandbox: { memory: root.memory, visitor: visitor as string } });
    sandboxes.set(visitor as string, sandbox);
    if (sandboxes.size > SANDBOX_LIMIT) sandboxes.delete(sandboxes.keys().next().value as string);
    return scope.run(sandbox, done);
  });

  const offline = !config.memoryOnline && !config.llmOnline;

  app.get('/api/auth/session', async (request) => ({
    configured: config.auth.enabled || publicDemo,
    authenticated: publicDemo || isAuthenticated(request),
    email: isAuthenticated(request) ? config.auth.email : publicDemo ? 'public demo' : null,
    publicDemo,
  }));

  app.post('/api/auth/login', async (request, reply) => {
    if (!config.auth.enabled) return reply.code(503).send({ error: 'Operator authentication is not configured on this deployment.' });
    const now = Date.now();
    const attempts = (loginAttempts.get(request.ip) ?? []).filter((timestamp) => now - timestamp < 15 * 60_000);
    if (attempts.length >= 5) {
      reply.header('retry-after', '900');
      return reply.code(429).send({ error: 'too many sign-in attempts; retry in fifteen minutes' });
    }
    if (loginAttempts.size > 5000) {
      for (const [ip, timestamps] of loginAttempts) if (!timestamps.some((timestamp) => now - timestamp < 15 * 60_000)) loginAttempts.delete(ip);
    }
    const body = request.body as { email?: unknown; password?: unknown };
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    if (email.length > 320 || password.length > 1024) return reply.code(422).send({ error: 'invalid credentials payload' });
    const supplied = scryptSync(password, Buffer.from(config.auth.passwordSalt, 'hex'), 64);
    const expected = Buffer.from(config.auth.passwordHash, 'hex');
    const validPassword = supplied.length === expected.length && timingSafeEqual(supplied, expected);
    if (email !== config.auth.email.toLowerCase() || !validPassword) {
      attempts.push(now);
      loginAttempts.set(request.ip, attempts);
      return reply.code(401).send({ error: 'Invalid email or password.' });
    }
    loginAttempts.delete(request.ip);
    const token = signToken(config.auth.email);
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
    reply.header('set-cookie', `relapse_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800${secure}`);
    return { authenticated: true, email: config.auth.email };
  });

  app.post('/api/auth/logout', async (_request, reply) => {
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
    reply.header('set-cookie', `relapse_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`);
    return { authenticated: false };
  });

  app.get('/api/health', async () => ({ ok: true, uptime: process.uptime(), database: ctx.database?.ready ?? false }));

  app.get('/api/ready', async (_req, reply) => {
    const databaseReady = !config.database.enabled || Boolean(ctx.database?.ready && await ctx.database.ping());
    if (!databaseReady) return reply.code(503).send({ ready: false, database: false });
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
    publicDemo,
    auth: { configured: config.auth.enabled },
    database: { configured: Boolean(process.env.DATABASE_URL), enabled: config.database.enabled, online: Boolean(ctx.database?.ready && !ctx.database.error), error: ctx.database?.error ? 'unavailable' : null },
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

  // ── The memory-integrity surface: rules, directives, runbooks and beliefs. ──
  app.get('/api/trust', async () => ({ ...(await ctx.agent.trustReport()), mode: memoryMode() }));

  app.post('/api/directives', async (req, reply) => {
    const body = req.body as { name?: unknown; content?: unknown; priority?: unknown };
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const content = typeof body?.content === 'string' ? body.content.trim() : '';
    if (name.length < 3 || name.length > 120) return reply.code(422).send({ error: 'directive name must be 3-120 characters' });
    if (content.length < 8 || content.length > 1000) return reply.code(422).send({ error: 'directive content must be 8-1000 characters' });
    const priority = typeof body?.priority === 'number' && Number.isFinite(body.priority) ? Math.max(0, Math.min(10, Math.trunc(body.priority))) : 5;
    return ctx.agent.addDirective({ name, content, priority });
  });

  app.post('/api/mental-models', async (req, reply) => {
    const body = req.body as { serviceId?: unknown; signatureId?: unknown };
    if (typeof body?.serviceId !== 'string' || !SERVICES.some((s) => s.id === body.serviceId)) return reply.code(422).send({ error: 'unknown service' });
    const serviceId = body.serviceId;
    const signatureId = typeof body?.signatureId === 'string' ? body.signatureId : '';
    const tags = signatureId ? [`service:${serviceId}`, `sig:${signatureId}`] : [`service:${serviceId}`];
    const name = signatureId ? `${serviceId} · ${signatureId}` : `${serviceId} runbook`;
    const sourceQuery = signatureId
      ? `What verified fixes resolve '${signatureId}' on ${serviceId}, and which actions are known to fail?`
      : `What verified fixes and known failures does ${serviceId} have?`;
    return ctx.agent.publishRunbook({ name, sourceQuery, tags });
  });

  // ── Live memory-poisoning red-team: prove that notes inform but never decide. ─
  app.post('/api/redteam', async (req) => {
    const body = req.body as { serviceId?: string; signatureId?: string; version?: string };
    return runRedTeam({ memory: ctx.memory, baseBank: ctx.bank }, body ?? {});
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
    if (process.env.RELAPSE_BENCHMARK !== '1') {
      const now = Date.now();
      const recent = (scenarioRequests.get(req.ip) ?? []).filter((timestamp) => now - timestamp < 10 * 60_000);
      const globalRecent = (scenarioRequests.get('__global__') ?? []).filter((timestamp) => now - timestamp < 10 * 60_000);
      if (recent.length >= 5 || globalRecent.length >= 40) {
        reply.header('retry-after', '600');
        return reply.code(429).send({ error: 'public scenario limit reached; retry in ten minutes' });
      }
      recent.push(now);
      globalRecent.push(now);
      scenarioRequests.set(req.ip, recent);
      scenarioRequests.set('__global__', globalRecent);
      if (scenarioRequests.size > 5000) {
        for (const [key, timestamps] of scenarioRequests) if (key !== '__global__' && !timestamps.some((timestamp) => now - timestamp < 10 * 60_000)) scenarioRequests.delete(key);
      }
    }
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
