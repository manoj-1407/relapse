import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { Context } from '../src/context.js';
import { agentBackend, buildMcpServer } from '../src/mcp.js';
import { buildServer } from '../src/server.js';

interface GuardStructured {
  verdict: string;
  reason: string;
  alternatives: string[];
  evidence: { class: string; text: string }[];
}

const structured = (result: unknown): GuardStructured => (result as unknown as { structuredContent: GuardStructured }).structuredContent;
const textOf = (result: unknown): string => ((result as unknown as { content: { type: string; text: string }[] }).content[0]?.text ?? '');

/**
 * The MCP surface: four tools any agent runtime can call. Exercised in-process
 * over a linked transport pair, so the test proves the tools and their schemas,
 * not Fastify.
 */
describe('Agent Guard over MCP (stdio-shaped, in-process)', () => {
  let client: Client;

  beforeAll(async () => {
    const ctx = new Context();
    const server = buildMcpServer(agentBackend(ctx.agent));
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: 'relapse-test', version: '1.0.0' });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  });

  afterAll(async () => {
    await client.close();
  });

  it('advertises exactly the four guard tools', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(['explain_verdict', 'guard_action', 'recommend_action', 'record_outcome']);
    expect(tools.every((tool) => (tool.description ?? '').length > 20)).toBe(true);
  });

  it('blocks an action after its failure is recorded through the same session', async () => {
    const action = {
      domain: 'coding' as const,
      subject: 'repo/orbit',
      version: 'v2',
      signature: 'n-plus-one-query',
      proposedAction: 'add-query-in-loop',
    };

    const first = await client.callTool({ name: 'guard_action', arguments: action });
    expect(structured(first).verdict).toBe('allow');

    const recorded = await client.callTool({
      name: 'record_outcome',
      arguments: { ...action, outcome: 'failed', note: 'patched by hand after the deploy' },
    });
    expect((recorded as unknown as { structuredContent: { ok: boolean } }).structuredContent.ok).toBe(true);

    const second = await client.callTool({ name: 'guard_action', arguments: action });
    expect(structured(second).verdict).toBe('block');
    expect(structured(second).evidence.some((entry) => entry.class === 'verified')).toBe(true);
    expect(textOf(second)).toContain('BLOCK');
  });

  it('recommends a verified action and refuses to invent one', async () => {
    const base = { domain: 'ci' as const, subject: 'pipeline-canary', version: 'build-9', signature: 'flaky-integration' };

    const empty = await client.callTool({ name: 'recommend_action', arguments: base });
    expect(textOf(empty)).toContain('No action is verified');

    await client.callTool({ name: 'record_outcome', arguments: { ...base, proposedAction: 'pin-test-image', outcome: 'worked' } });
    const withHistory = await client.callTool({ name: 'recommend_action', arguments: base });
    expect(textOf(withHistory)).toContain('pin-test-image');
  });

  it('explains a verdict by trust class', async () => {
    const args = { domain: 'sre' as const, subject: 'search-api', version: 'v4', signature: 'slow-query', proposedAction: 'restart-pods' };
    await client.callTool({ name: 'record_outcome', arguments: { ...args, outcome: 'failed' } });
    const explained = await client.callTool({ name: 'explain_verdict', arguments: args });
    const text = textOf(explained);
    expect(text).toContain('# Guard verdict: BLOCK');
    expect(text).toContain('## Verified outcomes');
    expect(text).toContain('## Assertions');
  });

  it('rejects an unknown domain at the schema boundary', async () => {
    const bad = await client.callTool({
      name: 'guard_action',
      arguments: { domain: 'nope', subject: 'x', version: 'v1', signature: 's', proposedAction: 'a' },
    });
    expect(bad.isError).toBe(true);
  });
});

/**
 * The remote mount at `/mcp`. A real MCP client attaches to a listening server
 * and completes the guard loop, proving the Streamable HTTP session is stateful.
 */
describe('Agent Guard over MCP (Streamable HTTP mount)', () => {
  let app: Awaited<ReturnType<typeof buildServer>>;
  let client: Client;

  beforeAll(async () => {
    app = await buildServer(new Context(), { publicDemo: true });
    await app.listen({ port: 0, host: '127.0.0.1' });
    const address = app.server.address();
    const port = address && typeof address === 'object' ? address.port : 0;
    client = new Client({ name: 'relapse-http-test', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)));
  });

  afterAll(async () => {
    await client.close();
    await app.close();
  });

  it('guards and records over HTTP in one session', async () => {
    const action = {
      domain: 'sre' as const,
      subject: 'payments-api',
      version: 'v7',
      signature: 'connection-leak',
      proposedAction: 'bump-max-connections',
    };
    const first = await client.callTool({ name: 'guard_action', arguments: action });
    expect(structured(first).verdict).toBe('allow');

    const recorded = await client.callTool({ name: 'record_outcome', arguments: { ...action, outcome: 'failed' } });
    expect((recorded as unknown as { structuredContent: { ok: boolean } }).structuredContent.ok).toBe(true);

    const second = await client.callTool({ name: 'guard_action', arguments: action });
    expect(structured(second).verdict).toBe('block');
  });

  it('is gated when public demo mode is off', async () => {
    const gated = await buildServer(new Context(), { publicDemo: false });
    try {
      const res = await gated.inject({ method: 'POST', url: '/mcp', headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' }, payload: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '0' } } } });
      expect(res.statusCode).toBe(401);
    } finally {
      await gated.close();
    }
  });
});
