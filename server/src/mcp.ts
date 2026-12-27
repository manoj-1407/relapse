/**
 * Relapse Agent Guard over the Model Context Protocol.
 *
 * One guard, spoken by every agent runtime. The MCP surface is deliberately the
 * same primitive as the HTTP API and the SDK: an agent asks whether it may run an
 * action, and reports what happened afterwards. Nothing else.
 *
 * Two transports share one tool set:
 *  - stdio  — the default for Claude Code, Cursor, Trae and local agents. The
 *             process speaks to a Relapse deployment over the shipped SDK.
 *  - HTTP   — a stateless-per-session Streamable HTTP mount at `POST /mcp`, so a
 *             remote agent can attach without a local binary.
 */
import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';

import { RelapseClient } from '@relapse/guard';
import type { Relapse } from './agent.js';
import type { GuardDomain, GuardOutcome, GuardRequest, GuardResult } from './types.js';

/**
 * The narrow contract every MCP tool needs. Both an in-process agent and a
 * remote `RelapseClient` satisfy it, so the tools never care where memory lives.
 */
export interface GuardBackend {
  guard(request: GuardRequest): Promise<GuardResult>;
  record(outcome: GuardOutcome): Promise<{ redacted: number }>;
}

/** Guard in-process: used by the `/mcp` HTTP mount inside the Relapse server. */
export function agentBackend(agent: Relapse): GuardBackend {
  return {
    guard: (request) => agent.guard(request),
    record: (outcome) => agent.recordAction(outcome),
  };
}

/** Guard a remote deployment through the shipped SDK: used by the stdio bridge. */
export function clientBackend(client: RelapseClient): GuardBackend {
  return {
    guard: (request) => client.guard(request),
    record: (outcome) => client.record(outcome),
  };
}

const DOMAINS = ['sre', 'coding', 'ci'] as const;
const VERDICTS = ['allow', 'block', 'stale', 'escalate'] as const;
const EVIDENCE_CLASSES = ['verified', 'observation', 'assertion'] as const;

/** A request that can never appear in memory, so `recommend_action` returns only proven work. */
const RECOMMEND_SENTINEL = '__recommend__';

const guardResultSchema = z.object({
  verdict: z.enum(VERDICTS),
  action: z.string(),
  subject: z.string(),
  version: z.string(),
  reason: z.string(),
  evidence: z.array(
    z.object({
      id: z.string(),
      class: z.enum(EVIDENCE_CLASSES),
      text: z.string(),
      version: z.string().optional(),
      at: z.string().optional(),
    }),
  ),
  alternatives: z.array(z.string()),
  memoryMode: z.enum(['hindsight', 'offline']),
  requestId: z.string(),
});

const actionInput = {
  domain: z.enum(DOMAINS).describe('What kind of agent is acting: sre, coding or ci.'),
  subject: z.string().min(1).max(200).describe('The thing acting: a service, a repository or a pipeline.'),
  version: z.string().min(1).max(100).describe('The version under test. A rule applies only to the version it was learned on.'),
  signature: z.string().min(1).max(200).describe('The failure signature in play, e.g. "db-pool-exhaustion".'),
  proposedAction: z.string().min(1).max(160).describe('The action the agent is about to run.'),
};

function textBlock(text: string) {
  return { content: [{ type: 'text' as const, text }] };
}

/** A compact, agent-readable rendering of a verdict: the answer first, provenance second. */
function renderGuard(result: GuardResult): string {
  const lines = [
    `${result.verdict.toUpperCase()} — ${result.reason}`,
    `subject: ${result.subject} @ ${result.version}   requestId: ${result.requestId}`,
  ];
  if (result.evidence.length) {
    lines.push('', 'Evidence (strongest first):');
    for (const entry of result.evidence) lines.push(`  [${entry.class}] ${entry.text}`);
  }
  if (result.alternatives.length) lines.push('', `Verified alternatives: ${result.alternatives.join(', ')}`);
  return lines.join('\n');
}

/** A narrative explanation, grouped by trust class so a reader sees why the verdict holds. */
function explainGuard(result: GuardResult): string {
  const byClass = (className: (typeof EVIDENCE_CLASSES)[number]) => result.evidence.filter((entry) => entry.class === className);
  const section = (title: string, blurb: string, className: (typeof EVIDENCE_CLASSES)[number]) => {
    const rows = byClass(className);
    if (!rows.length) return [`## ${title}`, `${blurb} _None recorded._`];
    return [`## ${title}`, blurb, ...rows.map((entry) => `- ${entry.text}${entry.at ? ` _(${entry.at})_` : ''}`)];
  };
  return [
    `# Guard verdict: ${result.verdict.toUpperCase()}`,
    result.reason,
    '',
    `Subject **${result.subject}** at **${result.version}**. Memory mode: \`${result.memoryMode}\`. Request \`${result.requestId}\`.`,
    '',
    ...section('Verified outcomes', 'Recorded results that actually ran. These decide the verdict.', 'verified'),
    '',
    ...section('Observations', 'Patterns Hindsight consolidated from repeated outcomes. They inform, they do not command.', 'observation'),
    '',
    ...section('Assertions', 'Human notes. They can never block an action on their own.', 'assertion'),
    '',
    result.alternatives.length ? `## Safer, verified actions\n${result.alternatives.map((action) => `- ${action}`).join('\n')}` : '## Safer, verified actions\n_No verified working action is on record for this version yet._',
  ].join('\n');
}

/**
 * Build the MCP server: four tools, one enforced rule. Reused verbatim by both
 * transports so stdio and HTTP behave identically.
 */
export function buildMcpServer(backend: GuardBackend, info: { name?: string; version?: string } = {}): McpServer {
  const server = new McpServer({ name: info.name ?? 'relapse-guard', version: info.version ?? '1.0.0' });

  server.registerTool(
    'guard_action',
    {
      title: 'Guard an action before it runs',
      description:
        "Ask Relapse whether an action may run, here, on this version. Returns allow, block, stale or escalate, the evidence behind it, and safer verified alternatives. Call this before a risky action — a deploy, a migration, a retry, a code change.",
      inputSchema: actionInput,
      outputSchema: guardResultSchema.shape,
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      const result = await backend.guard({
        domain: args.domain,
        subject: args.subject,
        context: { version: args.version, signature: args.signature },
        proposedAction: args.proposedAction,
      });
      return { ...textBlock(renderGuard(result)), structuredContent: result as unknown as Record<string, unknown> };
    },
  );

  server.registerTool(
    'recommend_action',
    {
      title: 'Recommend a verified action',
      description: 'Return the actions verified to work on this subject and version, best-first. Use it when you do not yet have a candidate action, or after a block.',
      inputSchema: {
        domain: z.enum(DOMAINS),
        subject: z.string().min(1).max(200),
        version: z.string().min(1).max(100),
        signature: z.string().min(1).max(200),
      },
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      const result = await backend.guard({
        domain: args.domain,
        subject: args.subject,
        context: { version: args.version, signature: args.signature },
        proposedAction: RECOMMEND_SENTINEL,
      });
      const alternatives = result.alternatives.filter((action) => action !== RECOMMEND_SENTINEL);
      const text = alternatives.length
        ? `Verified on ${args.subject} ${args.version}:\n${alternatives.map((action, index) => `${index + 1}. ${action}`).join('\n')}`
        : `No action is verified to work on ${args.subject} ${args.version} yet. The guard will not invent one.`;
      return textBlock(text);
    },
  );

  server.registerTool(
    'explain_verdict',
    {
      title: 'Explain why the guard decided',
      description: 'Return a human-readable explanation of a guard verdict, grouped by trust class: verified outcomes, then observations, then assertions.',
      inputSchema: actionInput,
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      const result = await backend.guard({
        domain: args.domain,
        subject: args.subject,
        context: { version: args.version, signature: args.signature },
        proposedAction: args.proposedAction,
      });
      return textBlock(explainGuard(result));
    },
  );

  server.registerTool(
    'record_outcome',
    {
      title: 'Record what actually happened',
      description:
        'Report the real result of an action that ran: worked or failed. This is the half that teaches the guard — the next guard_action call can then block or promote the action. Optional note is redacted and stored as an assertion.',
      inputSchema: {
        ...actionInput,
        outcome: z.enum(['worked', 'failed']).describe('What really happened.'),
        note: z.string().max(4000).optional().describe('Optional operator note. Redacted; never used as evidence on its own.'),
      },
      outputSchema: { ok: z.boolean(), redacted: z.number() },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      const { redacted } = await backend.record({
        domain: args.domain,
        subject: args.subject,
        context: { version: args.version, signature: args.signature },
        action: args.proposedAction,
        outcome: args.outcome,
        note: args.note,
      });
      const text = `Recorded ${args.outcome}: ${args.proposedAction} on ${args.subject} ${args.version}${redacted ? ` (${redacted} secret${redacted === 1 ? '' : 's'} redacted)` : ''}.`;
      return { ...textBlock(text), structuredContent: { ok: true, redacted } };
    },
  );

  return server;
}

/**
 * Options for the HTTP mount. The caller owns authentication and context
 * resolution because those live in the Fastify server, not here.
 */
export interface McpHttpOptions {
  /** True when the deployment runs the open, sandboxed public demo. */
  publicDemo: boolean;
  /** Whether the request carries a valid operator session. */
  isAuthorized: (request: Pick<FastifyRequest, 'headers'>) => boolean;
  /** Resolve the Context for a new session — the per-visitor sandbox in demo mode. */
  resolveContext: () => { agent: Relapse };
}

/**
 * Mount the Streamable HTTP transport at `/mcp`. Sessions are stateful: one
 * session keeps one backend, so an agent can guard and then record against the
 * same memory. A DELETE closes the session.
 */
export function mountMcpHttp(app: FastifyInstance, options: McpHttpOptions): void {
  const sessions = new Map<string, { transport: StreamableHTTPServerTransport; server: McpServer }>();

  const reject = (reply: FastifyReply, code: number, message: string, httpStatus: number) =>
    reply.code(httpStatus).send({ jsonrpc: '2.0', error: { code, message }, id: null });

  const handle = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!options.publicDemo && !options.isAuthorized(request)) {
      return reject(reply, -32001, 'operator authentication required', 401);
    }

    const header = request.headers['mcp-session-id'];
    const sessionId = Array.isArray(header) ? header[0] : header;
    if (sessionId) {
      const existing = sessions.get(sessionId);
      if (!existing) return reject(reply, -32000, 'unknown or expired session', 404);
      reply.hijack();
      await existing.transport.handleRequest(request.raw, reply.raw, request.body);
      return;
    }

    if (request.method !== 'POST') return reject(reply, -32000, 'a session id header is required', 400);

    const ctx = options.resolveContext();
    const server = buildMcpServer(agentBackend(ctx.agent));
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (id) => { sessions.set(id, { transport, server }); },
    });
    transport.onclose = () => { if (transport.sessionId) sessions.delete(transport.sessionId); };
    await server.connect(transport);
    reply.hijack();
    await transport.handleRequest(request.raw, reply.raw, request.body);
  };

  app.post('/mcp', handle);
  app.get('/mcp', handle);
  app.delete('/mcp', handle);

  app.addHook('onClose', async () => {
    for (const { transport } of sessions.values()) await transport.close().catch(() => {});
    sessions.clear();
  });
}

/**
 * Run the stdio bridge. Reads its target from the environment so an agent config
 * is a one-liner. Nothing but MCP frames may touch stdout, so every log goes to stderr.
 */
export async function runStdioMcpServer(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const baseUrl = env.RELAPSE_API_URL ?? 'http://127.0.0.1:3000';
  const client = new RelapseClient({ baseUrl, session: env.RELAPSE_API_SESSION });
  if (!env.RELAPSE_API_SESSION && env.RELAPSE_API_EMAIL && env.RELAPSE_API_PASSWORD) {
    try {
      await client.login(env.RELAPSE_API_EMAIL, env.RELAPSE_API_PASSWORD);
    } catch (err) {
      console.error('[relapse-mcp] sign-in failed:', err instanceof Error ? err.message : err);
    }
  }
  const server = buildMcpServer(clientBackend(client));
  await server.connect(new StdioServerTransport());
  console.error(`[relapse-mcp] relapsing against ${baseUrl} over stdio`);
}

export { RECOMMEND_SENTINEL };
export type { GuardDomain };
