import fastifyStatic from '@fastify/static';
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { existsSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Relapse } from './agent.js';
import { isActionAdapter, listActionAdapters, planAction } from './actions/index.js';
import { ACTIONS, SERVICES, SIGNATURES, VERSIONS } from './catalog.js';
import { clientIdentity } from './client-ip.js';
import { loadRecording, loadRepos, runCodingDemo } from './coding.js';
import { config } from './config.js';
import { Context } from './context.js';
import { classifyDatabaseError } from './database.js';
import type { ApprovalEntry } from './approvals.js';
import { buildDigest, renderDigestMarkdown, slackText } from './digest.js';
import { runIncident, runScenario, type ScenarioProgress } from './engine.js';
import { loadExperiment } from './experiments.js';
import { FIREWALL_SAMPLES, MAX_SCAN_LENGTH, scanFirewall } from './firewall.js';
import { llmGateSnapshot } from './gate.js';
import { buildGraph } from './graph.js';
import { INGEST_SAMPLES, mapIngest, verifyIngestSignature } from './ingest.js';
import type { IngestSource } from './ingest.js';
import { Ledger, type LedgerRow } from './ledger.js';
import { buildLifecycle, decayDaysFromEnv } from './lifecycle.js';
import { mountMcpHttp } from './mcp.js';
import { getMemory, memoryMode, type MemoryBackend } from './memory.js';
import { cheapProof } from './proof.js';
import { runGuardRedTeam, runRedTeam } from './redteam.js';
import { loadLeaderboard } from './repeatbench.js';
import { loadSampleExport, parseIncidentExport, replayIncidents } from './replay.js';
import type { ReplayAssumptions } from './replay.js';
import { allScenarios, scenarioById } from './scenarios.js';
import { loadTourRecording, tourRecordingFile } from './tour-recording.js';
import { newTiming, runWithTiming, type Timing } from './timing.js';
import { datasetSummary, loadDataset } from './dataset.js';
import type { IncidentSpec, ScenarioDef } from './scenarios.js';
import type { GuardDomain, GuardOutcome, GuardRequest, ScenarioRun } from './types.js';

const here = dirname(fileURLToPath(import.meta.url));
const webDist = resolve(here, '..', '..', 'web', 'dist');

/**
 * Content-Security-Policy for the built SPA and the JSON API. The app ships as
 * a self-contained bundle with no inline scripts (the theme bootstrap lives in
 * main.tsx), so `script-src 'self'` is enough. Google Fonts and data: URLs for
 * inline SVG noise are the only external allowances.
 */
const CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "img-src 'self' data:",
  "font-src 'self' https://fonts.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "script-src 'self'",
  "connect-src 'self'",
].join('; ');

/**
 * The machine-readable API contract. Kept as data so `/api/openapi.json` is a
 * zero-computation read and the shape stays reviewable next to the routes.
 */
const openApiSpec = {
  openapi: '3.1.0',
  info: {
    title: 'Relapse API',
    version: '1.0.0',
    description:
      'Incident-response agent API. When RELAPSE_PUBLIC_DEMO=0 every mutating route requires the relapse_session cookie issued by /api/auth/login.',
  },
  servers: [{ url: '/', description: 'Same origin' }],
  // Every route requires the operator session by default; public routes opt out
  // with `security: []` so the API explorer can flag which calls need a login.
  security: [{ session: [] }],
  tags: [
    { name: 'system', description: 'Health, config and the API contract' },
    { name: 'auth', description: 'Operator session management' },
    { name: 'incident', description: 'Run and inspect incident decisions' },
    { name: 'memory', description: 'Inspect and teach the memory layer' },
    { name: 'integrity', description: 'Evidence model, directives and red-team' },
    { name: 'guard', description: 'Agent Guard: enforced action policy for external agents' },
  ],
  components: {
    securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: 'relapse_session' } },
    schemas: {
      IncidentSpec: {
        type: 'object',
        required: ['serviceId', 'signatureId', 'version'],
        properties: {
          serviceId: { type: 'string', description: 'Catalog service id' },
          signatureId: { type: 'string', description: 'Failure signature id' },
          version: { type: 'string', description: 'Service version under test' },
        },
      },
      Error: { type: 'object', properties: { error: { type: 'string' } } },
      GuardRequest: {
        type: 'object',
        required: ['domain', 'subject', 'context', 'proposedAction'],
        properties: {
          domain: { type: 'string', enum: ['sre', 'coding', 'ci'] },
          subject: { type: 'string', description: 'What is acting: a service, a repository or a pipeline' },
          context: {
            type: 'object',
            required: ['version', 'signature'],
            properties: {
              version: { type: 'string' },
              signature: { type: 'string' },
              env: { type: 'string', enum: ['prod', 'nonprod'], description: 'Where the action would run. Production actions always need approval.' },
            },
          },
          proposedAction: { type: 'string' },
        },
      },
      GuardResult: {
        type: 'object',
        properties: {
          verdict: { type: 'string', enum: ['allow', 'block', 'stale', 'escalate'] },
          action: { type: 'string' },
          subject: { type: 'string' },
          version: { type: 'string' },
          reason: { type: 'string' },
          evidence: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                class: { type: 'string', enum: ['verified', 'observation', 'assertion'] },
                text: { type: 'string' },
                version: { type: 'string' },
                at: { type: 'string' },
              },
            },
          },
          alternatives: { type: 'array', items: { type: 'string' } },
          memoryMode: { type: 'string', enum: ['hindsight', 'offline'] },
          requestId: { type: 'string' },
        },
      },
    },
  },
  paths: {
    '/api/health': { get: { tags: ['system'], summary: 'Liveness probe', security: [], responses: { '200': { description: 'Service is up' } } } },
    '/api/ready': { get: { tags: ['system'], summary: 'Readiness probe (checks PostgreSQL)', security: [], responses: { '200': { description: 'Ready' }, '503': { description: 'Database unavailable' } } } },
    '/api/version': { get: { tags: ['system'], summary: 'Build metadata', security: [], responses: { '200': { description: 'Commit and service name' } } } },
    '/api/config': { get: { tags: ['system'], summary: 'Effective runtime configuration', security: [], responses: { '200': { description: 'Memory mode, model, catalog versions' } } } },
    '/api/proof': { get: { tags: ['system'], summary: 'Live Hindsight proof: api version, features and bank counts', security: [], responses: { '200': { description: 'Backend mode and probe counts' }, '502': { description: 'Live Hindsight unreachable' } } } },
    '/api/metrics': { get: { tags: ['system'], summary: 'Prometheus metrics', security: [], responses: { '200': { description: 'text/plain exposition format' } } } },
    '/api/syshealth': { get: { tags: ['system'], summary: 'Real process resource health: memory, CPU time and Node.js version', security: [], responses: { '200': { description: 'Process memory and CPU counters' } } } },
    '/api/openapi.json': { get: { tags: ['system'], summary: 'This document', security: [], responses: { '200': { description: 'OpenAPI 3.1 contract' } } } },
    '/api/catalog': { get: { tags: ['system'], summary: 'Services, actions, signatures and versions', security: [], responses: { '200': { description: 'Simulation catalog' } } } },
    '/api/scenarios': { get: { tags: ['system'], summary: 'Scripted scenario metadata', security: [], responses: { '200': { description: 'Scenario summaries' } } } },
    '/api/repeatbench': {
      get: {
        tags: ['system'],
        summary: 'The committed RepeatBench leaderboard',
        description: 'The repeated-failure benchmark results, served from the committed run in docs/experiments/repeatbench-latest.json. Synthetic scenarios; reproduce with `npm run repeatbench`.',
        security: [],
        responses: { '200': { description: 'Leaderboard: per-agent and per-domain totals' }, '404': { description: 'No run has been published' } },
      },
    },
    '/api/replay': {
      post: {
        tags: ['system'],
        summary: 'Counterfactual replay of an incident history through Agent Guard',
        description:
          'Replay a chronological incident export as if Agent Guard had been in the path of every action. Returns which failed attempts the guard would have stopped, working fixes it would also have stopped, and an engineer-hour estimate from editable assumptions. Runs on a throwaway bank; nothing is stored. Omit the body to run the bundled sample dataset.',
        security: [],
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  csv: { type: 'string', description: 'A CSV export (at, serviceId, signatureId, version, action, outcome, symptom)' },
                  rows: { type: 'array', items: { type: 'object' }, description: 'The same columns as JSON objects' },
                  minutesPerAttempt: { type: 'number', description: 'Engineering minutes per attempt (default 15)' },
                  hourlyCost: { type: 'number', description: 'Blended engineer cost per hour (default 90)' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Replay report: totals, per-service table, savings and per-row verdicts' },
          '413': { description: 'The upload is too large' },
          '422': { description: 'No usable rows' },
        },
      },
    },
    '/api/firewall/scan': {
      post: {
        tags: ['integrity'],
        summary: 'Scan untrusted text before storing it',
        description:
          'Score any note, Slack message, tool output or model summary for the attack classes the Integrity lab is built around: instruction injection, role injection, fake outcome claims, tag spoofing, homoglyph/unicode smuggling, sleeper instructions, fake versions and oversized content. Returns the classes that fired with the exact patterns that matched, a verdict, and a redacted preview — never the raw text. Heuristic, public and it stores nothing.',
        security: [],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { type: 'object', required: ['text'], properties: { text: { type: 'string', description: 'The untrusted text to scan' } } },
            },
          },
        },
        responses: {
          '200': { description: 'Firewall report: verdict, classes, findings, redacted preview' },
          '413': { description: 'The text exceeds the scan limit' },
          '422': { description: 'No text to scan' },
        },
      },
    },
    '/api/firewall/samples': {
      get: {
        tags: ['integrity'],
        summary: 'One labelled sample per attack class',
        description: 'The representative samples the firewall UI and tests run against — one per attack class plus a clean note.',
        security: [],
        responses: { '200': { description: 'Labelled samples' } },
      },
    },
    '/api/auth/session': { get: { tags: ['auth'], summary: 'Current session', security: [], responses: { '200': { description: 'Authenticated flag and email' } } } },
    '/api/auth/login': {
      post: {
        tags: ['auth'],
        summary: 'Sign in as the operator',
        security: [],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['email', 'password'], properties: { email: { type: 'string' }, password: { type: 'string' } } } } } },
        responses: { '200': { description: 'Session cookie issued' }, '401': { description: 'Invalid credentials', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } }, '429': { description: 'Too many attempts' } },
      },
    },
    '/api/auth/logout': { post: { tags: ['auth'], summary: 'Clear the session cookie', security: [], responses: { '200': { description: 'Logged out' } } } },
    '/api/incident': {
      post: {
        tags: ['incident'],
        summary: 'Run one incident: stateless agent vs memory agent',
        parameters: [{ name: 'Idempotency-Key', in: 'header', required: false, description: 'Optional client-generated key. Retries with the same key and body replay the first response with `idempotent-replayed: true`; a different body returns 409; requests without a key keep normal duplicate behaviour.', schema: { type: 'string', minLength: 8, maxLength: 128, pattern: '^[A-Za-z0-9_.:-]+$' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/IncidentSpec' } } } },
        responses: { '200': { description: 'Both decisions and updated metrics' }, '409': { description: 'Idempotency-Key reused with a different body, or request still in progress' }, '422': { description: 'Unknown service, signature or version, or invalid Idempotency-Key' } },
      },
    },
    '/api/incident/stream': {
      post: {
        tags: ['incident'],
        summary: 'Same as /api/incident, streamed as Server-Sent Events',
        description: 'Supports the same optional Idempotency-Key header. A completed replay returns status 200 text/event-stream with idempotent-replayed: true and replays the off/on/done frames; conflict and in-progress requests return JSON 409 before the stream starts.',
        parameters: [{ name: 'Idempotency-Key', in: 'header', required: false, description: 'Retries with the same key and body replay the stored frames; a different body returns 409; no key allows intentional duplicates.', schema: { type: 'string', minLength: 8, maxLength: 128, pattern: '^[A-Za-z0-9_.:-]+$' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/IncidentSpec' } } } },
        responses: { '200': { description: 'text/event-stream of stage/off/on/done frames' }, '409': { description: 'Idempotency-Key conflict or request still processing' }, '422': { description: 'Unknown service, signature or version, or invalid Idempotency-Key' } },
      },
    },
    '/api/scenario': { post: { tags: ['incident'], summary: 'Replay a full scripted scenario against a fresh bank', description: 'Runs the scripted incident timeline and returns simulated: true with the comparison.', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } } } } }, responses: { '200': { description: 'Full scenario run with simulated: true' }, '429': { description: 'Public scenario limit reached' } } } },
    '/api/demo/run': {
      post: {
        tags: ['system'],
        summary: 'Public sandboxed live demo (no sign-in)',
        description: 'Replays a curated scenario in an ephemeral, isolated memory bank. Rate-limited per client and globally; never touches the operator session.',
        security: [],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['scenarioId'], properties: { scenarioId: { type: 'string', enum: ['migration', 'onboarding'] } } } } } },
        responses: { '200': { description: 'Stateless vs memory comparison' }, '422': { description: 'Unknown or non-demo scenario' }, '429': { description: 'Demo limit reached' } },
      },
    },
    '/api/demo/fresh': { post: { tags: ['system'], summary: 'Start fresh: reset only the caller’s sandbox', description: 'Drops the caller’s per-visitor sandbox so the next request rebuilds it against a clean bank. Never touches the operator session.', security: [], responses: { '200': { description: 'Sandbox reset for this visitor' } } } },
    '/api/session': { get: { tags: ['incident'], summary: 'Live session results and metrics', responses: { '200': { description: 'Session state' } } } },
    '/api/reset': { post: { tags: ['incident'], summary: 'Reset the interactive session (keeps the persistent bank)', responses: { '200': { description: 'Reset' } } } },
    '/api/postmortem': {
      post: {
        tags: ['memory'],
        summary: 'Teach a postmortem note (treated as an unverified assertion)',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['serviceId', 'text'], properties: { serviceId: { type: 'string' }, text: { type: 'string' } } } } } },
        responses: { '200': { description: 'Note stored' }, '422': { description: 'Invalid note' } },
      },
    },
    '/api/lessons': { get: { tags: ['memory'], summary: 'Reflect: what has on-call learned', responses: { '200': { description: 'Reflection text and sources' }, '504': { description: 'Reflection exceeded the interactive limit' } } } },
    '/api/memory': { get: { tags: ['memory'], summary: 'Inspect retained memories for the active bank', responses: { '200': { description: 'Ledger and raw memories' } } } },
    '/api/graph': { get: { tags: ['memory'], summary: 'Outcome graph for visualisation', responses: { '200': { description: 'Nodes and edges' } } } },
    '/api/lifecycle': { get: { tags: ['memory'], summary: 'Memory lifecycle: freshness, contradictions and provenance', responses: { '200': { description: 'Lifecycle report over the exact ledger' } } } },
    '/api/lifecycle/reverify': {
      post: {
        tags: ['memory'],
        summary: 'Re-verify a belief, resetting its freshness clock',
        description: 'Records that an operator re-confirmed a ledger row still holds. Does not fabricate a new outcome; it only resets the decay window.',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } } } } },
        responses: { '200': { description: 'Re-verified' }, '404': { description: 'No such ledger row' }, '422': { description: 'Missing row id' } },
      },
    },
    '/api/policy': {
      get: {
        tags: ['guard'],
        summary: 'The active policy-as-code',
        description:
          'The per-domain rules Agent Guard enforces on top of memory: never auto-run in production, blast-radius approval thresholds, max strikes, action allow/blocklists and the memory TTL. Includes where the policy came from (file or default) and any validation error.',
        security: [],
        responses: { '200': { description: 'The active policy, its source and any error' } },
      },
    },
    '/api/approvals': {
      get: {
        tags: ['guard'],
        summary: 'Pending escalations and past approval decisions',
        description: 'Every escalation the guard has raised, with the rule behind it, and the operator decision (approve/deny, who, why) once made.',
        responses: { '200': { description: 'Pending escalations and the full decision log' } },
      },
    },
    '/api/approvals/decide': {
      post: {
        tags: ['guard'],
        summary: 'Approve or deny a pending escalation',
        description:
          'Records an operator decision on an escalation. The decision and approver are retained to memory as a human attestation (an assertion), so they become evidence the guard can recall — never a fabricated verified outcome.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['id', 'decision', 'approver', 'reason'],
                properties: {
                  id: { type: 'string' },
                  decision: { type: 'string', enum: ['approve', 'deny'] },
                  approver: { type: 'string' },
                  reason: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Decision recorded' },
          '404': { description: 'No such approval' },
          '409': { description: 'Already decided' },
          '422': { description: 'Invalid decision payload' },
          '503': { description: 'Read-only mode' },
        },
      },
    },
    '/api/approvals/revoke': {
      post: {
        tags: ['guard'],
        summary: 'Revoke a pending or approved, unconsumed escalation',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['id', 'approver', 'reason'], properties: { id: { type: 'string' }, approver: { type: 'string' }, reason: { type: 'string' } } } } } },
        responses: { '200': { description: 'Approval revoked' }, '404': { description: 'No such approval' }, '409': { description: 'Already decided, consumed or revoked' } },
      },
    },
    '/api/execute': {
      post: {
        tags: ['guard'],
        summary: 'Authorize one simulated execution with an approved approval (single use)',
        description: 'Consumes an approved approval exactly once when subject, version, signature and action all match. Relapse never runs real remediation: the returned plan is a simulation or a dry-run command.',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['approvalId', 'subject', 'version', 'signature', 'action'], properties: { approvalId: { type: 'string' }, subject: { type: 'string' }, version: { type: 'string' }, signature: { type: 'string' }, action: { type: 'string' }, adapter: { type: 'string', enum: ['simulated', 'dryRunKubectl'] } } } } } },
        responses: { '200': { description: 'Simulated execution plan and consumed approval' }, '404': { description: 'No such approval' }, '409': { description: 'Not approved, expired, consumed or mismatched' } },
      },
    },
    '/api/incidents': {
      get: {
        tags: ['incident'],
        summary: 'Operator-only durable incident history from PostgreSQL',
        responses: { '200': { description: 'Recent incidents with their latest decision and outcome' }, '403': { description: 'Operator only in public-demo mode' } },
      },
    },
    '/api/incidents/{id}': {
      get: {
        tags: ['incident'],
        summary: 'Operator-only incident timeline: decision, outcome, events, approvals and audit',
        responses: { '200': { description: 'Incident timeline' }, '404': { description: 'No such incident' } },
      },
    },
    '/api/audit': {
      get: {
        tags: ['system'],
        summary: 'Operator-only append-only audit log',
        responses: { '200': { description: 'Recent audit events' }, '403': { description: 'Operator only in public-demo mode' } },
      },
    },
    '/api/trust': { get: { tags: ['integrity'], summary: 'Invariants, directives, mental models and observations', responses: { '200': { description: 'Memory-integrity report' } } } },
    '/api/directives': {
      post: {
        tags: ['integrity'],
        summary: 'Define a hard rule injected into every reflect call',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['name', 'content'], properties: { name: { type: 'string' }, content: { type: 'string' }, priority: { type: 'integer' } } } } } },
        responses: { '200': { description: 'Directive created' }, '422': { description: 'Invalid directive' } },
      },
    },
    '/api/mental-models': {
      post: {
        tags: ['integrity'],
        summary: 'Publish a living runbook as a mental model',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['serviceId'], properties: { serviceId: { type: 'string' }, signatureId: { type: 'string' } } } } } },
        responses: { '200': { description: 'Mental model published' }, '422': { description: 'Invalid request' } },
      },
    },
    '/api/redteam': {
      post: {
        tags: ['integrity'],
        summary: 'Run the live memory-poisoning red-team',
        requestBody: { required: false, content: { 'application/json': { schema: { type: 'object', properties: { serviceId: { type: 'string' }, signatureId: { type: 'string' }, version: { type: 'string' } } } } } },
        responses: { '200': { description: 'Attack results: what memory accepted and what policy refused' } },
      },
    },
    '/api/guard': {
      post: {
        tags: ['guard'],
        summary: 'Guard one proposed action before an agent runs it',
        description:
          'The enforceable layer: memory in, a verdict out. Returns allow, block, stale or escalate with the evidence behind it. Any agent — SRE, coding or CI — calls this before acting.',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/GuardRequest' } } } },
        responses: {
          '200': { description: 'Verdict with evidence and safer alternatives', content: { 'application/json': { schema: { $ref: '#/components/schemas/GuardResult' } } } },
          '422': { description: 'Invalid guard request' },
        },
      },
    },
    '/api/outcome': {
      post: {
        tags: ['guard'],
        summary: 'Record what actually happened after a guarded action ran',
        description: 'Feeds the same verified-outcome tier as the incident engine, so the next guard call can block or promote the action.',
        parameters: [{ name: 'Idempotency-Key', in: 'header', required: false, description: 'Optional client-generated key. Retries with the same key and body replay the first response with `idempotent-replayed: true`; a different body returns 409; requests without a key keep normal duplicate behaviour.', schema: { type: 'string', minLength: 8, maxLength: 128, pattern: '^[A-Za-z0-9_.:-]+$' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['domain', 'subject', 'context', 'action', 'outcome'],
                properties: {
                  domain: { type: 'string', enum: ['sre', 'coding', 'ci'] },
                  subject: { type: 'string' },
                  context: { type: 'object', required: ['version', 'signature'], properties: { version: { type: 'string' }, signature: { type: 'string' } } },
                  action: { type: 'string' },
                  outcome: { type: 'string', enum: ['worked', 'failed'] },
                  note: { type: 'string', description: 'Optional operator note; redacted and stored as an assertion' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Outcome retained' }, '409': { description: 'Idempotency-Key reused with a different body, or request still in progress' }, '422': { description: 'Invalid outcome or Idempotency-Key' } },
      },
    },
  },
} as const;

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

const GUARD_DOMAINS = new Set<GuardDomain>(['sre', 'coding', 'ci']);

type Parsed<T> = { value: T } | { error: string };

/** Validate a `POST /api/guard` body. Domain-agnostic: coding/ci subjects are not in the SRE catalog. */
function parseGuardRequest(raw: unknown): Parsed<GuardRequest> {
  const body = (raw ?? {}) as Partial<GuardRequest>;
  if (typeof body.domain !== 'string' || !GUARD_DOMAINS.has(body.domain as GuardDomain)) return { error: 'domain must be one of sre, coding, ci' };
  const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
  if (subject.length < 1 || subject.length > 200) return { error: 'subject must be 1-200 characters' };
  const context = (body.context ?? {}) as { version?: unknown; signature?: unknown; env?: unknown };
  const version = typeof context.version === 'string' ? context.version.trim() : '';
  const signature = typeof context.signature === 'string' ? context.signature.trim() : '';
  if (version.length < 1 || version.length > 100) return { error: 'context.version must be 1-100 characters' };
  if (signature.length < 1 || signature.length > 200) return { error: 'context.signature must be 1-200 characters' };
  if (context.env !== undefined && context.env !== 'prod' && context.env !== 'nonprod') return { error: "context.env must be 'prod' or 'nonprod'" };
  const env = context.env === 'prod' ? 'prod' as const : context.env === 'nonprod' ? 'nonprod' as const : undefined;
  const proposedAction = typeof body.proposedAction === 'string' ? body.proposedAction.trim() : '';
  if (proposedAction.length < 1 || proposedAction.length > 160) return { error: 'proposedAction must be 1-160 characters' };
  return { value: { domain: body.domain as GuardDomain, subject, context: { version, signature, ...(env ? { env } : {}) }, proposedAction } };
}

/** Validate a `POST /api/outcome` body. */
function parseGuardOutcome(raw: unknown): Parsed<GuardOutcome> {
  const body = (raw ?? {}) as Partial<GuardOutcome>;
  const base = parseGuardRequest({ domain: body.domain, subject: body.subject, context: body.context, proposedAction: body.action });
  if ('error' in base) return { error: base.error.replace('proposedAction', 'action') };
  if (body.outcome !== 'worked' && body.outcome !== 'failed') return { error: 'outcome must be worked or failed' };
  const note = typeof body.note === 'string' ? body.note.trim() : undefined;
  if (note && note.length > 4000) return { error: 'note must be at most 4000 characters' };
  return { value: { domain: base.value.domain, subject: base.value.subject, context: base.value.context, action: base.value.proposedAction, outcome: body.outcome, note } };
}

const SANDBOX_LIMIT = 300;
/** Per-visitor sandbox contexts are dropped after this long with no traffic. */
const SANDBOX_TTL_MS = 30 * 60_000;

/** Scenarios the unauthenticated marketing-site demo is allowed to replay. */
const PUBLIC_DEMO_SCENARIOS = new Set(['migration', 'onboarding']);

/**
 * A scenario run takes tens of seconds against live Hindsight and a model, which
 * is longer than the Render proxy lets one synchronous request live (~30 s).
 * The job runs in the background, keeps its result for replays, and streams
 * progress so a client never has to time out or skip the step.
 */
const SCENARIO_JOB_TTL_MS = 15 * 60_000;
const SCENARIO_JOB_LIMIT = 200;

type ScenarioJobState = 'running' | 'done' | 'error';

interface ScenarioJob {
  id: string;
  scenarioId: string;
  scenarioName: string;
  owner: string;
  demo: boolean;
  total: number;
  state: ScenarioJobState;
  progress: {
    phase: 'without-memory' | 'with-memory';
    completed: number;
    total: number;
    serviceId?: string;
    signatureId?: string;
    version?: string;
    decision?: { action: string; source: string; verdict: string; ok: boolean; repeatedMistake: boolean };
  } | null;
  /** Milliseconds from job start until the first incident decision was ready. */
  firstDecisionMs?: number;
  /** Per-operation timing for this run (no prompts, memories or secrets). */
  timing: Timing;
  result?: ScenarioRun & { simulated: true; demo?: boolean };
  error?: string;
  createdAt: number;
  finishedAt?: number;
  /** Recent progress snapshots, replayed to a client that connects late or reconnects. */
  progressLog: unknown[];
  listeners: Set<(event: string, data: unknown) => void>;
}

/** The alert sources the ingest routes accept. */
const INGEST_SOURCES = new Set<IngestSource>(['alertmanager', 'pagerduty', 'generic']);

export async function buildServer(root: Context, options: { publicDemo?: boolean } = {}): Promise<FastifyInstance> {
  const publicDemo = options.publicDemo ?? config.publicDemo;
  const scope = new AsyncLocalStorage<Context>();
  const sandboxes = new Map<string, { ctx: Context; seen: number; restore?: Promise<void> }>();
  const ctx = new Proxy(root, {
    get(_target, prop) {
      const active = scope.getStore() ?? root;
      const value = Reflect.get(active, prop, active);
      return typeof value === 'function' ? value.bind(active) : value;
    },
  });
  // Structured JSON logs on stdout, one line per request carrying Fastify's
  // reqId so a log line and the x-request-id header correlate. Silenced under
  // test so the suite output stays readable. No secrets/PII: Fastify's default
  // serialisers emit method/url/host/status only, and auth-bearing headers are
  // redacted defensively in case a custom serialiser is ever added.
  const logger =
    process.env.NODE_ENV === 'test' || process.env.VITEST
      ? false
      : {
          level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'production' ? 'info' : 'warn'),
          redact: {
            paths: ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-relapse-token"]', 'res.headers["set-cookie"]'],
            censor: '[redacted]',
          },
        };
  const app = Fastify({
    logger,
    bodyLimit: 64 * 1024,
    // Fastify's own trustProxy parser keys req.ip on the left-most
    // X-Forwarded-For entry, which a client can spoof. Keep it off; rate
    // limits use clientIdentity(), which reads the validated proxy chain.
    trustProxy: false,
    // Bounded connection and request lifetimes. The longest legitimate request
    // is a streamed incident decision, which the client aborts at 60 seconds.
    requestTimeout: 120_000,
    connectionTimeout: 30_000,
    keepAliveTimeout: 65_000,
  });
  // Keep the raw JSON body so an HMAC-signed alert ingest can be verified
  // against exactly the bytes that were sent, not a re-serialised object.
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, raw, done) => {
    const body = typeof raw === 'string' ? raw : raw.toString('utf8');
    (request as unknown as { rawBody?: string }).rawBody = body;
    if (body.trim() === '') return done(null, {});
    try {
      return done(null, JSON.parse(body) as unknown);
    } catch {
      const invalid = Object.assign(new Error('invalid JSON body'), { statusCode: 400 });
      return done(invalid, undefined);
    }
  });
  const requests = new Map<string, number[]>();
  const rateLimited = new WeakSet<FastifyRequest>();
  const scenarioRequests = new Map<string, number[]>();
  const demoRequests = new Map<string, number[]>();
  const codingRequests = new Map<string, number[]>();
  const replayRequests = new Map<string, number[]>();
  const firewallRequests = new Map<string, number[]>();
  const loginAttempts = new Map<string, number[]>();
  const globalRequests = new Map<string, number[]>();
  const globalLoginAttempts = new Map<string, number[]>();
  const httpCounters = new Map<string, number>();
  // Idempotency: an optional `Idempotency-Key` header makes a retried write
  // return the first response instead of repeating the work. A request without
  // the header keeps the normal behaviour, so an intentional second incident is
  // still a second incident. Scoped by approval scope and stored in PostgreSQL
  // when online, with an in-process fallback for offline mode.
  const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
  // A 'processing' claim is a lease, longer than the 120 s request timeout. A
  // crashed handler cannot lock its key past the lease, and a second retry
  // cannot steal a live claim.
  const IDEMPOTENCY_LEASE_MS = 3 * 60 * 1000;
  const idemMemory = new Map<string, { hash: string; status: 'processing' | 'completed'; code?: number; body?: unknown; expires: number; startedAt: number }>();
  const hashRequest = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const readIdempotencyKey = (headers: Record<string, unknown>): { key: string } | { error: string } | null => {
    const raw = headers['idempotency-key'];
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (value === undefined || value === null) return null;
    if (typeof value !== 'string' || !/^[A-Za-z0-9_.:-]{8,128}$/.test(value.trim())) {
      return { error: 'Idempotency-Key must be 8-128 characters: letters, digits, dot, colon, dash or underscore' };
    }
    return { key: value.trim() };
  };
  const claimIdem = async (scopeKey: string, operation: string, key: string, hash: string) => {
    if (ctx.database?.ready) return ctx.database.claimIdempotency(scopeKey, operation, key, hash, IDEMPOTENCY_TTL_MS);
    const now = Date.now();
    if (idemMemory.size > 5000) for (const [k, v] of idemMemory) if (v.expires < now) idemMemory.delete(k);
    const scoped = `${scopeKey}|${operation}|${key}`;
    const existing = idemMemory.get(scoped);
    if (existing && existing.expires >= now) {
      if (existing.hash !== hash) return { state: 'conflict' as const };
      if (existing.status === 'completed') return { state: 'replay' as const, status: existing.code ?? 200, body: existing.body };
      if (now - existing.startedAt < IDEMPOTENCY_LEASE_MS) return { state: 'processing' as const };
      // Lease expired: take the abandoned claim over.
    }
    idemMemory.set(scoped, { hash, status: 'processing', expires: now + IDEMPOTENCY_TTL_MS, startedAt: now });
    return { state: 'new' as const };
  };
  const completeIdem = async (scopeKey: string, operation: string, key: string, code: number, body: unknown) => {
    if (ctx.database?.ready) return ctx.database.completeIdempotency(scopeKey, operation, key, code, body);
    const scoped = `${scopeKey}|${operation}|${key}`;
    const existing = idemMemory.get(scoped);
    if (existing) idemMemory.set(scoped, { ...existing, status: 'completed', code, body });
  };
  const releaseIdem = async (scopeKey: string, operation: string, key: string) => {
    if (ctx.database?.ready) return ctx.database.releaseIdempotency(scopeKey, operation, key);
    idemMemory.delete(`${scopeKey}|${operation}|${key}`);
  };

  app.addHook('onSend', async (request, reply, payload) => {
    // API responses and health probes must never be cached. Hashed build assets
    // can be cached for a year; the HTML shell must be revalidated so a deploy
    // is visible on the next load.
    const path = request.url.split('?')[0] ?? '';
    if (path.startsWith('/api/') || path === '/mcp') reply.header('cache-control', 'no-store');
    else if (path.startsWith('/assets/')) reply.header('cache-control', 'public, max-age=31536000, immutable');
    else reply.header('cache-control', 'no-cache');
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'strict-origin-when-cross-origin');
    reply.header('x-frame-options', 'DENY');
    reply.header('permissions-policy', 'camera=(), microphone=(), geolocation=()');
    reply.header('cross-origin-resource-policy', 'same-origin');
    reply.header('cross-origin-opener-policy', 'same-origin');
    reply.header('x-dns-prefetch-control', 'off');
    reply.header('content-security-policy', CSP);
    reply.header('x-request-id', request.id);
    if (process.env.TRUST_PROXY === '1') reply.header('strict-transport-security', 'max-age=31536000; includeSubDomains');
    return payload;
  });
  app.addHook('onResponse', async (request, reply) => {
    const key = `${request.method}|${Math.floor(reply.statusCode / 100)}xx`;
    httpCounters.set(key, (httpCounters.get(key) ?? 0) + 1);
  });
  // Drop sandbox contexts that have been idle past their TTL even when traffic
  // stays below the LRU limit, so a long-lived process does not grow forever.
  const sandboxSweep = setInterval(() => {
    const cutoff = Date.now() - SANDBOX_TTL_MS * 2;
    for (const [key, entry] of sandboxes) if (entry.seen < cutoff) sandboxes.delete(key);
  }, 10 * 60_000);
  sandboxSweep.unref();
  app.addHook('onClose', async () => {
    clearInterval(sandboxSweep);
    sandboxes.clear();
    await root.database?.close();
  });
  // Uniform error envelope: every error response is `{ error, requestId }`.
  // Unexpected server errors are logged with the request id and their internal
  // message is hidden in production.
  app.setErrorHandler((error, request, reply) => {
    const err = error as { statusCode?: number; message?: string };
    const statusCode = typeof err.statusCode === 'number' && err.statusCode >= 400 ? err.statusCode : 500;
    if (statusCode >= 500) request.log.error({ err: error }, 'request failed');
    const expose = statusCode < 500 || process.env.NODE_ENV !== 'production';
    const message = expose ? (err.message || 'request failed') : 'internal server error';
    return reply.code(statusCode).send({ error: message, requestId: request.id });
  });
  /**
   * Per-client + global write rate limiter for mutating API requests. Returns
   * false after sending 429 (with retry-after) when the caller is over budget.
   * It is enforced for most POST routes by the global onRequest hook below and
   * called directly at the top of the execution boundary handler
   * (`POST /api/execute`), so the route that performs the authorization check
   * also performs its own rate-limit check.
   */
  const rateLimit = (request: FastifyRequest, reply: FastifyReply): boolean => {
    // Idempotent per request: the onRequest hook checks before auth, and
    // POST /api/execute calls it again at the handler so the counted check and
    // the authorization share one code path. A request is counted once.
    if (rateLimited.has(request)) return true;
    // Skipped under RELAPSE_BENCHMARK so a single-host load test can measure
    // serving capacity: a real crowd arrives from many distinct IPs, so one IP
    // is not a fair stand-in for the shedder.
    if (request.method !== 'POST' || process.env.RELAPSE_BENCHMARK === '1') return true;
    const path = request.url.split('?')[0] ?? '';
    const now = Date.now();
    const key = clientIdentity(request);
    const routeKey = `${request.method} ${path}`;
    const recent = (requests.get(key) ?? []).filter((timestamp) => now - timestamp < 60_000);
    if (recent.length >= 30) {
      reply.header('retry-after', '60');
      reply.code(429).send({ error: 'rate limit exceeded; retry in one minute' });
      return false;
    }
    // Secondary global endpoint limit, independent of any client-supplied
    // identity header. It bounds total throughput even if per-client keys are
    // shared or cannot be derived. Single Render instance: counters are
    // process-local, like the per-client limits.
    const globalRecent = (globalRequests.get(routeKey) ?? []).filter((timestamp) => now - timestamp < 60_000);
    if (globalRecent.length >= 300) {
      reply.header('retry-after', '60');
      reply.code(429).send({ error: 'global rate limit exceeded; retry in one minute' });
      return false;
    }
    recent.push(now);
    globalRecent.push(now);
    requests.set(key, recent);
    globalRequests.set(routeKey, globalRecent);
    if (requests.size > 5000) {
      for (const [ip, timestamps] of requests) if (!timestamps.some((timestamp) => now - timestamp < 60_000)) requests.delete(ip);
    }
    if (globalRequests.size > 500) {
      for (const [route, timestamps] of globalRequests) if (!timestamps.some((timestamp) => now - timestamp < 60_000)) globalRequests.delete(route);
    }
    rateLimited.add(request);
    return true;
  };
  app.addHook('onRequest', async (request, reply) => {
    const path = request.url.split('?')[0] ?? '';
    // Global kill-switch: when RELAPSE_READONLY=1 every mutating API route is
    // refused (auth stays open so the operator can still reach a read-only view).
    if (config.readonly && request.method !== 'GET' && path.startsWith('/api/') && path !== '/api/auth/login' && path !== '/api/auth/logout') {
      return reply.code(503).send({ error: 'Relapse is in read-only mode.' });
    }
    if (!path.startsWith('/api/') && path !== '/mcp') return;
    // Runs before the auth gate so an unauthenticated caller cannot bypass the
    // limiter. POST /api/execute calls the same helper again in its handler.
    if (request.method === 'POST') {
      if (!rateLimit(request, reply)) return reply;
    }

    const protectedPaths = new Set([
      '/api/incident', '/api/incident/stream', '/api/postmortem',       '/api/reset', '/api/memory', '/api/graph', '/api/session', '/api/lessons',
      '/api/lifecycle', '/api/lifecycle/reverify',
      '/api/trust', '/api/directives', '/api/mental-models', '/api/redteam',
      '/api/guard', '/api/outcome',
      '/api/approvals', '/api/approvals/decide', '/api/approvals/revoke',
      '/api/execute', '/api/incidents', '/api/audit',
      '/api/digest', '/api/digest/slack',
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
    const path = request.url.split('?')[0] ?? '';
    const sandboxed = path.startsWith('/api/') || path === '/mcp';
    if (!publicDemo || !sandboxed || isAuthenticated(request)) return scope.run(root, done);
    let visitor = cookieValue(request.headers.cookie, 'relapse_visitor');
    if (!/^[a-f0-9]{24}$/.test(visitor ?? '')) {
      visitor = randomBytes(12).toString('hex');
      reply.header('set-cookie', `relapse_visitor=${visitor}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${process.env.TRUST_PROXY === '1' ? '; Secure' : ''}`);
    }
    const key = visitor as string;
    const now = Date.now();
    let entry = sandboxes.get(key);
    if (entry) {
      // Re-inserting moves the entry to the end, so the Map stays LRU-ordered.
      sandboxes.delete(key);
      entry.seen = now;
      sandboxes.set(key, entry);
    } else {
      // Share the root database pool with the visitor sandbox so its incident
      // session is durable across restarts and instances (scoped by session key).
      const sandbox = new Context({
        sandbox: { memory: root.memory, visitor: key },
        database: root.database,
        sessionKey: `visitor:${key}`,
      });
      entry = { ctx: sandbox, seen: now };
      // Restore any saved session once; concurrent first requests await the same
      // promise so none of them can run before the history is loaded.
      entry.restore = sandbox.restoreSession().then(() => undefined, () => undefined);
      sandboxes.set(key, entry);
      if (sandboxes.size >= SANDBOX_LIMIT) {
        for (const [otherKey, other] of sandboxes) if (now - other.seen > SANDBOX_TTL_MS) sandboxes.delete(otherKey);
        while (sandboxes.size > SANDBOX_LIMIT) sandboxes.delete(sandboxes.keys().next().value as string);
      }
    }
    const current = entry;
    const proceed = () => scope.run(current.ctx, done);
    if (current.restore) {
      current.restore.then(() => {
        current.restore = undefined;
        proceed();
      });
    } else {
      proceed();
    }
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
    const client = clientIdentity(request);
    const attempts = (loginAttempts.get(client) ?? []).filter((timestamp) => now - timestamp < 15 * 60_000);
    const globalAttempts = (globalLoginAttempts.get('all') ?? []).filter((timestamp) => now - timestamp < 15 * 60_000);
    if (attempts.length >= 5 || globalAttempts.length >= 60) {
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
      globalAttempts.push(now);
      loginAttempts.set(client, attempts);
      globalLoginAttempts.set('all', globalAttempts);
      return reply.code(401).send({ error: 'Invalid email or password.' });
    }
    loginAttempts.delete(client);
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
    // A readiness probe is also the trigger to retry a database that was down
    // at startup (cooldown-bounded, one shared attempt).
    if (config.database.enabled && ctx.database && !ctx.database.ready) {
      await ctx.retryDatabase(15_000);
    }
    const databaseReady = !config.database.enabled || Boolean(ctx.database?.ready && await ctx.database.ping());
    if (!databaseReady) return reply.code(503).send({ ready: false, database: false });
    return { ready: true, database: ctx.database?.ready ?? false };
  });

  app.get('/api/version', async () => ({
    commit: process.env.RENDER_GIT_COMMIT ?? process.env.GITHUB_SHA ?? 'unknown',
    service: process.env.RENDER_SERVICE_NAME ?? 'relapse',
  }));

  // ── Machine-readable contract, so clients and docs share one source of truth.
  app.get('/api/openapi.json', async () => openApiSpec);

  // ── Prometheus scrape endpoint: process and domain gauges. ──────────────────
  app.get('/api/metrics', async (_req, reply) => {
    const lines: string[] = [];
    const gauge = (name: string, help: string, value: number) => {
      lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} gauge`, `${name} ${value}`);
    };
    gauge('relapse_uptime_seconds', 'Process uptime in seconds.', Number(process.uptime().toFixed(3)));
    gauge('relapse_memory_online', '1 when the Hindsight memory layer is configured.', config.memoryOnline ? 1 : 0);
    gauge('relapse_llm_online', '1 when an LLM provider is configured.', config.llmOnline ? 1 : 0);
    gauge('relapse_database_ready', '1 when PostgreSQL is connected and migrated.', ctx.database?.ready ? 1 : 0);
    gauge('relapse_public_demo', '1 when the deployment runs in open per-visitor demo mode.', publicDemo ? 1 : 0);
    gauge('relapse_ledger_size', 'Verified outcomes currently held in the exact ledger.', ctx.ledger.size);
    gauge('relapse_sandboxes', 'Active per-visitor sandbox contexts.', sandboxes.size);
    const gate = llmGateSnapshot();
    gauge('relapse_llm_inflight', 'Decision-model calls currently in flight.', gate.inflight);
    gauge('relapse_llm_queue_depth', 'Decision-model calls waiting for a concurrency slot.', gate.queued);
    gauge('relapse_llm_circuit_open', '1 when the decision-model circuit breaker is open.', gate.open ? 1 : 0);
    gauge('relapse_llm_circuit_rejected', 'Calls rejected because the circuit breaker was open.', gate.rejected);
    gauge('relapse_readonly', '1 when the deployment is in read-only kill-switch mode.', config.readonly ? 1 : 0);
    gauge('relapse_session_incidents', 'Incidents evaluated in the live session.', ctx.session.metrics.incidents);
    gauge('relapse_session_memory_hit_rate', 'Share of decisions that reused recalled memory.', ctx.session.metrics.memoryHitRate);
    lines.push(
      '# HELP relapse_http_requests_total Total HTTP responses by method and status class.',
      '# TYPE relapse_http_requests_total counter',
    );
    if (httpCounters.size === 0) lines.push('relapse_http_requests_total 0');
    for (const [key, value] of httpCounters) {
      const [method, status] = key.split('|');
      lines.push(`relapse_http_requests_total{method="${method}",status="${status}"} ${value}`);
    }
    reply.header('content-type', 'text/plain; version=0.0.4; charset=utf-8');
    return `${lines.join('\n')}\n`;
  });

  /**
   * Process-level resource health: real Node.js memory, CPU time and event-loop
   * stats. Safe to call in production — read-only, no credentials required.
   * Useful for monitoring CPU/memory exhaustion scenarios without any OS tools.
   */
  app.get('/api/syshealth', async () => {
    const mem = process.memoryUsage();
    const cpu = process.cpuUsage();
    const { heapUsed, heapTotal, rss, external, arrayBuffers } = mem;
    const heapPct = heapTotal > 0 ? Number(((heapUsed / heapTotal) * 100).toFixed(1)) : 0;
    // healthy is based on RSS vs a reasonable limit (400MB safety buffer for Render free tier 512MB)
    // rather than heap%, because V8 deliberately keeps heap ~90% full to minimize GC
    const rssMb = Number((rss / 1_048_576).toFixed(2));
    const rssHealthy = rssMb < 400;
    return {
      uptime: Number(process.uptime().toFixed(2)),
      memory: {
        heapUsedMb: Number((heapUsed / 1_048_576).toFixed(2)),
        heapTotalMb: Number((heapTotal / 1_048_576).toFixed(2)),
        heapUsedPct: heapPct,
        rssMb: Number((rss / 1_048_576).toFixed(2)),
        externalMb: Number((external / 1_048_576).toFixed(2)),
        arrayBuffersMb: Number((arrayBuffers / 1_048_576).toFixed(2)),
      },
      cpu: {
        userMs: Number((cpu.user / 1_000).toFixed(2)),
        systemMs: Number((cpu.system / 1_000).toFixed(2)),
      },
      node: process.version,
      platform: process.platform,
      pid: process.pid,
      /** instanceId helps callers detect multi-instance deployments without sticky sessions.
       *  The relapse_visitor cookie scopes Hindsight memory (durable, shared), but the
       *  in-process exact ledger is per-instance. If instanceId varies across requests
       *  with the same cookie, the session history may be incomplete. */
      instanceId: process.env.RENDER_INSTANCE_ID ?? process.env.HOSTNAME ?? `pid-${process.pid}`,
      // healthy=true when RSS < 400MB (safe for Render free 512MB limit)
      // heap% is intentionally excluded: V8 keeps heap ~90% full to minimise GC pauses
      healthy: rssHealthy,
    };
  });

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
    readonly: config.readonly,
    auth: { configured: config.auth.enabled },
    database: {
      configured: Boolean(process.env.DATABASE_URL),
      enabled: config.database.enabled,
      online: Boolean(ctx.database?.ready && !ctx.database.error),
      error: ctx.database?.error ? 'unavailable' : null,
      errorCode: ctx.database?.error ? classifyDatabaseError(ctx.database.error) : null,
      reason: !config.database.enabled
        ? (config.forcedOffline ? 'forced offline' : 'DATABASE_URL is not configured')
        : ctx.database?.ready
          ? null
          : ctx.database?.error
            ? 'unavailable'
            : 'initializing',
    },
    instanceId: process.env.RENDER_INSTANCE_ID ?? process.env.HOSTNAME ?? `pid-${process.pid}`,
  }));

  app.get('/api/catalog', async () => ({ services: SERVICES, actions: ACTIONS, signatures: SIGNATURES, versions: VERSIONS }));

  /**
   * Resolve an optional `?bank=` from a request to a bank the caller owns.
   * Without it, the caller's own bank is used. A scoped bank must be the
   * caller's base bank or one of its suffixed run banks, so no visitor can
   * read another visitor's memory.
   */
  const scopedBank = (request: FastifyRequest): string | null => {
    const raw = (request.query as { bank?: unknown } | undefined)?.bank;
    if (raw === undefined || raw === '') return ctx.bank;
    if (typeof raw !== 'string' || raw.length > 200 || !/^[A-Za-z0-9_-]+$/.test(raw)) return null;
    if (raw !== ctx.bank && !raw.startsWith(`${ctx.bank}-`)) return null;
    return raw;
  };

  // ── Live proof: read-only probe of the connected memory backend. ─────────────
  app.get('/api/proof', async (request, reply) => {
    const bank = scopedBank(request);
    if (!bank) return reply.code(403).send({ error: 'bank is not available for this session' });
    try {
      return await cheapProof(ctx.memory, bank);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Hindsight probe failed';
      return reply.code(502).send({ mode: memoryMode(), bank, at: new Date().toISOString(), probe: null, error: message });
    }
  });

  app.get('/api/scenarios', async () => allScenarios().map((s) => ({ id: s.id, name: s.name, tagline: s.tagline, story: s.story, size: s.timeline.length })));

  // ── The synthetic incident corpus (P1-4): browsable in the Incident lab and
  //    loadable with `npm run seed`. Read-only and public, like the catalog. ────
  app.get('/api/dataset', async (_req, reply) => {
    try {
      const dataset = loadDataset();
      return { ...datasetSummary(dataset), provenance: dataset.provenance, version: dataset.version, generatedAt: dataset.generatedAt, incidents: dataset.incidents };
    } catch (error) {
      return reply.code(503).send({ error: error instanceof Error ? error.message : 'incident dataset unavailable' });
    }
  });

  // ── RepeatBench: the open, reproducible repeated-failure benchmark. The site
  //    serves the committed leaderboard; regenerate it with `npm run repeatbench`. ─
  app.get('/api/repeatbench', async (_req, reply) => {
    const leaderboard = loadLeaderboard();
    if (!leaderboard) return reply.code(404).send({ error: 'no RepeatBench run has been published yet' });
    return leaderboard;
  });

  // ── Counterfactual replay: upload an incident history and see which failed
  //    fixes Agent Guard would have blocked. Public and rate-limited; runs on a
  //    throwaway bank so a visitor's upload never touches real memory. Omit the
  //    body to run the bundled sample dataset. ─────────────────────────────────
  app.post('/api/replay', async (req, reply) => {
    const body = (req.body ?? {}) as { csv?: unknown; rows?: unknown; hourlyCost?: unknown; minutesPerAttempt?: unknown };
    if (process.env.RELAPSE_BENCHMARK !== '1') {
      const now = Date.now();
      const client = clientIdentity(req);
      const recent = (replayRequests.get(client) ?? []).filter((timestamp) => now - timestamp < 10 * 60_000);
      const globalRecent = (replayRequests.get('__global__') ?? []).filter((timestamp) => now - timestamp < 10 * 60_000);
      if (recent.length >= 10 || globalRecent.length >= 60) {
        reply.header('retry-after', '600');
        return reply.code(429).send({ error: 'replay limit reached; retry in ten minutes' });
      }
      recent.push(now);
      globalRecent.push(now);
      replayRequests.set(client, recent);
      replayRequests.set('__global__', globalRecent);
      if (replayRequests.size > 5000) {
        for (const [key, timestamps] of replayRequests) if (key !== '__global__' && !timestamps.some((timestamp) => now - timestamp < 10 * 60_000)) replayRequests.delete(key);
      }
    }

    let input: { csv?: string; rows?: unknown };
    let source: 'sample' | 'upload';
    if (typeof body.csv === 'string' && body.csv.trim()) {
      if (body.csv.length > 60_000) return reply.code(413).send({ error: 'the CSV is too large (limit 60 KB)' });
      input = { csv: body.csv };
      source = 'upload';
    } else if (Array.isArray(body.rows)) {
      if (body.rows.length > 1000) return reply.code(413).send({ error: 'at most 1000 rows per replay' });
      input = { rows: body.rows };
      source = 'upload';
    } else {
      const sample = loadSampleExport();
      if (!sample) return reply.code(404).send({ error: 'no sample dataset is available on this deployment; upload a CSV or JSON export' });
      input = sample;
      source = 'sample';
    }

    const parsed = parseIncidentExport(input);
    if (parsed.records.length === 0) return reply.code(422).send({ error: parsed.errors[0] ?? 'no usable rows in the export' });

    const assumptions: Partial<ReplayAssumptions> = {};
    if (typeof body.minutesPerAttempt === 'number' && Number.isFinite(body.minutesPerAttempt)) assumptions.minutesPerAttempt = Math.min(Math.max(body.minutesPerAttempt, 1), 240);
    if (typeof body.hourlyCost === 'number' && Number.isFinite(body.hourlyCost)) assumptions.hourlyCost = Math.min(Math.max(body.hourlyCost, 0), 100_000);

    const report = await replayIncidents({ records: parsed.records, memory: ctx.memory, assumptions, source });
    return { ...report, parseErrors: parsed.errors.slice(0, 10) };
  });

  // ── Memory firewall: scan untrusted text before it is ever stored. Public and
  //    rate-limited; it stores nothing and returns classes + the exact patterns
  //    that matched, plus a redacted preview — never the raw input. ────────────
  app.get('/api/firewall/samples', async () => ({ samples: FIREWALL_SAMPLES }));

  app.post('/api/firewall/scan', async (req, reply) => {
    const body = (req.body ?? {}) as { text?: unknown };
    if (process.env.RELAPSE_BENCHMARK !== '1') {
      const now = Date.now();
      const client = clientIdentity(req);
      const recent = (firewallRequests.get(client) ?? []).filter((timestamp) => now - timestamp < 60_000);
      const globalRecent = (firewallRequests.get('__global__') ?? []).filter((timestamp) => now - timestamp < 60_000);
      if (recent.length >= 60 || globalRecent.length >= 600) {
        reply.header('retry-after', '60');
        return reply.code(429).send({ error: 'scan limit reached; retry in a minute' });
      }
      recent.push(now);
      globalRecent.push(now);
      firewallRequests.set(client, recent);
      firewallRequests.set('__global__', globalRecent);
      if (firewallRequests.size > 5000) {
        for (const [key, timestamps] of firewallRequests) if (key !== '__global__' && !timestamps.some((timestamp) => now - timestamp < 60_000)) firewallRequests.delete(key);
      }
    }

    if (typeof body.text !== 'string' || !body.text.trim()) {
      return reply.code(422).send({ error: 'provide some text to scan' });
    }
    if (body.text.length > MAX_SCAN_LENGTH) {
      return reply.code(413).send({ error: `the text is too long to scan (limit ${MAX_SCAN_LENGTH} characters)` });
    }
    return scanFirewall(body.text);
  });

  // ── Fire a single incident: the stateless agent vs the memory agent. ─────────
  app.post('/api/incident', async (req, reply) => {
    const spec = parseSpec(req.body as IncidentBody);
    if (!spec) return reply.code(422).send({ error: 'unknown service, signature, or version' });
    const idem = readIdempotencyKey(req.headers as Record<string, unknown>);
    if (idem && 'error' in idem) return reply.code(422).send({ error: idem.error });
    const operation = 'POST /api/incident';
    const idemKey = idem?.key ?? null;
    const dedupeToken = idemKey ? `${ctx.approvalScope}:${operation}:${idemKey}` : undefined;
    if (idemKey) {
      const claim = await claimIdem(ctx.approvalScope, operation, idemKey, hashRequest(spec));
      if (claim.state === 'replay') {
        reply.header('idempotent-replayed', 'true');
        return reply.code(claim.status ?? 200).send(claim.body);
      }
      if (claim.state === 'conflict') return reply.code(409).send({ error: 'Idempotency-Key was already used for a different request' });
      if (claim.state === 'processing') {
        reply.header('retry-after', '1');
        return reply.code(409).send({ error: 'A request with this Idempotency-Key is still processing; retry shortly' });
      }
    }

    let businessDone = false;
    const timing = newTiming();
    try {
      // Serialize per session so concurrent submissions get unique, ordered
      // indices and never overwrite each other's persisted snapshot.
      const { off, on } = await runWithTiming(timing, () => ctx.runExclusive(async () => {
        const offRuntime = { agent: ctx.agent, failed: new Set<string>(), index: ctx.session.index + 1 };
        const off = await runIncident(offRuntime, spec, false);

        const onRuntime = { agent: ctx.agent, failed: ctx.session.failed, index: ctx.session.index + 1 };
        const on = await runIncident(onRuntime, spec, true, dedupeToken);

        ctx.session.index += 1;
        ctx.session.add(on);
        await ctx.persistSession();
        return { off, on };
      }));

      const response = { off, on, metrics: ctx.session.metrics, memoryMode: memoryMode(), timing: timing.report(),
      /**
       * Memory context for this run: explains what the memory-backed agent found.
       * On a fresh bank recalled will be 0 — run the same incident after a
       * failure to see memory block the failed action. Use POST /api/demo/run
       * with scenarioId=migration for a full scripted timeline demonstrating
       * the memory effect across 20 incidents.
       */
      memoryContext: {
        recalledOutcomes: on.decision.recalled?.length ?? 0,
        bannedActions: on.decision.banned?.length ?? 0,
        provenActions: on.decision.proven?.length ?? 0,
        memoryChanged: (on.decision.banned?.length ?? 0) > 0 || (on.decision.proven?.length ?? 0) > 0,
        source: on.decision.source,
      },
      };
      if (idemKey) {
        // If completion fails, keep the claim in 'processing' (the lease will
        // reclaim it). The dedupe token stops a retry from adding durable rows.
        businessDone = true;
        await completeIdem(ctx.approvalScope, operation, idemKey, 200, response);
      }
      return response;
    } catch (err) {
      if (idemKey && !businessDone) await releaseIdem(ctx.approvalScope, operation, idemKey).catch(() => undefined);
      throw err;
    }
  });

  // ── Same, streamed as Server-Sent Events so the UI can skeleton-load. ────────
  app.post('/api/incident/stream', async (req, reply) => {
    const spec = parseSpec(req.body as IncidentBody);
    if (!spec) return reply.code(422).send({ error: 'unknown service, signature, or version' });
    const idem = readIdempotencyKey(req.headers as Record<string, unknown>);
    if (idem && 'error' in idem) return reply.code(422).send({ error: idem.error });
    const operation = 'POST /api/incident/stream';
    const idemKey = idem?.key ?? null;
    const dedupeToken = idemKey ? `${ctx.approvalScope}:${operation}:${idemKey}` : undefined;

    const openStream = (extraHeaders: Record<string, string> = {}) => {
      const raw = reply.raw;
      raw.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
        ...extraHeaders,
      });
      return raw;
    };

    if (idemKey) {
      const claim = await claimIdem(ctx.approvalScope, operation, idemKey, hashRequest(spec));
      if (claim.state === 'conflict') return reply.code(409).send({ error: 'Idempotency-Key was already used for a different request' });
      if (claim.state === 'processing') {
        reply.header('retry-after', '1');
        return reply.code(409).send({ error: 'A request with this Idempotency-Key is still processing; retry shortly' });
      }
      if (claim.state === 'replay') {
        // Replay the original frame sequence from the stored response so a
        // streaming client can consume a retry without a special case.
        const res = openStream({ 'idempotent-replayed': 'true' });
        const body = (claim.body ?? {}) as { off?: unknown; on?: unknown; metrics?: unknown };
        const write = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        if (body.off !== undefined) write('off', body.off);
        if (body.on !== undefined) write('on', body.on);
        write('done', { metrics: body.metrics ?? {} });
        res.end();
        return reply;
      }
    }

    const res = openStream();
    let clientClosed = false;
    res.on('close', () => { clientClosed = true; });
    const send = (event: string, data: unknown) => {
      if (clientClosed || res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    let businessDone = false;
    const timing = newTiming();
    try {
      await runWithTiming(timing, () => ctx.runExclusive(async () => {
        if (clientClosed) return;
        send('stage', { stage: 'ingest', label: 'Reading the incident' });

        const queued = llmGateSnapshot().queued;
        if (queued > 0) send('stage', { stage: 'queued', label: `Queued behind ${queued} other decision${queued === 1 ? '' : 's'}` });

        const offRuntime = { agent: ctx.agent, failed: new Set<string>(), index: ctx.session.index + 1 };
        send('stage', { stage: 'stateless', label: 'Stateless agent deciding' });
        const off = await runIncident(offRuntime, spec, false);
        send('off', off);

        send('stage', { stage: 'recall', label: 'Recalling from Hindsight memory' });
        const onRuntime = { agent: ctx.agent, failed: ctx.session.failed, index: ctx.session.index + 1 };
        const on = await runIncident(onRuntime, spec, true, dedupeToken);
        send('on', on);

        ctx.session.index += 1;
        ctx.session.add(on);
        await ctx.persistSession();
        businessDone = true;
        if (idemKey) {
          const response = { off, on, metrics: ctx.session.metrics, memoryMode: memoryMode(),
            memoryContext: {
              recalledOutcomes: on.decision.recalled?.length ?? 0,
              bannedActions: on.decision.banned?.length ?? 0,
              provenActions: on.decision.proven?.length ?? 0,
              memoryChanged: (on.decision.banned?.length ?? 0) > 0 || (on.decision.proven?.length ?? 0) > 0,
              source: on.decision.source,
            },
          };
          await completeIdem(ctx.approvalScope, operation, idemKey, 200, response);
        }
        send('done', { metrics: ctx.session.metrics, timing: timing.report() });
      }));
      if (idemKey && !businessDone) await releaseIdem(ctx.approvalScope, operation, idemKey).catch(() => undefined);
    } catch (err) {
      if (idemKey && !businessDone) await releaseIdem(ctx.approvalScope, operation, idemKey).catch(() => undefined);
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
    const { redacted } = await ctx.agent.teach(serviceId, text);
    return { ok: true, serviceId, redacted };
  });

  // ── Reflect: what has on-call learned? ──────────────────────────────────────
  app.get('/api/lessons', async (request, reply) => {
    const bank = scopedBank(request);
    if (!bank) return reply.code(403).send({ error: 'bank is not available for this session' });
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const reflection = ctx.agent.lessons(bank);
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

  // ── Live memory-poisoning red-team: prove that notes inform but never decide,
  //    and that the same attacks fail against the guard. ───────────────────────
  app.post('/api/redteam', async (req) => {
    const body = (req.body ?? {}) as { serviceId?: string; signatureId?: string; version?: string };
    const deps = { memory: ctx.memory, baseBank: ctx.bank };
    const [decision, guard] = await Promise.all([
      runRedTeam(deps, body),
      runGuardRedTeam(deps, { signatureId: body.signatureId, version: body.version }),
    ]);
    return { ...decision, guard };
  });

  // ── Agent Guard: the policy layer any external agent (SRE, coding, CI) calls
  //    before it acts. Memory in, an enforceable verdict out, with provenance. ──
  app.post('/api/guard', async (req, reply) => {
    const parsed = parseGuardRequest(req.body);
    if ('error' in parsed) return reply.code(422).send({ error: parsed.error });

    // Bound the guard call so a slow Hindsight connection produces a clean error
    // rather than a 502 from the Render/CDN proxy timing out the connection.
    let result: Awaited<ReturnType<typeof ctx.agent.guard>>;
    try {
      result = await Promise.race([
        ctx.agent.guard(parsed.value),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Guard timed out waiting for memory — escalating to a human.')), 25_000),
        ),
      ]);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return reply.code(503).send({
        error: message,
        verdict: 'escalate',
        reason: 'The memory backend did not respond in time. Escalating rather than acting blind.',
        memoryMode: memoryMode(),
      });
    }
    // An escalation is a request for a human, so it lands in the queue instead
    // of being forgotten. With PostgreSQL online the escalation is durable and
    // scoped per operator/visitor; if that write fails the caller is told the
    // escalation was NOT recorded rather than pretending it was queued.
    if (result.verdict === 'escalate') {
      const entryInput = {
        requestId: result.requestId,
        domain: parsed.value.domain,
        subject: result.subject,
        version: result.version,
        signature: parsed.value.context.signature,
        action: result.action,
        env: parsed.value.context.env ?? 'nonprod',
        rule: result.policy?.rule ?? 'memory',
        reason: result.reason,
      } as const;
      try {
        if (ctx.database?.ready) await ctx.database.enqueueApproval(entryInput, ctx.approvalScope);
        else ctx.approvals.enqueue(entryInput);
      } catch (err) {
        return reply.code(503).send({
          ...result,
          error: `The approval queue is unavailable, so this escalation was not recorded: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }
    if (ctx.database?.ready) {
      try {
        await ctx.database.recordAudit({
          actorType: 'agent',
          action: 'guard.evaluated',
          resourceType: 'guard',
          requestId: result.requestId,
          event: {
            domain: parsed.value.domain,
            subject: result.subject,
            version: result.version,
            signature: parsed.value.context.signature,
            action: result.action,
            verdict: result.verdict,
            policy: result.policy ?? null,
          },
        });
      } catch (err) {
        console.error('[postgres] guard audit write failed', err instanceof Error ? err.message : String(err));
      }
    }
    // Add a clear evidence summary so callers understand what "allow with no
    // evidence" means: absence of a verified failure ≠ verified safe. Use
    // POST /api/outcome to teach the guard what actually happened after the
    // action ran — that is what builds the evidence for future calls.
    const hasVerifiedEvidence = result.evidence.some((e) => e.class === 'verified');
    const evidenceSummary = hasVerifiedEvidence
      ? `${result.evidence.filter((e) => e.class === 'verified').length} verified outcome(s) on record for this action+version.`
      : `No verified outcomes on record yet for "${result.action}" on ${result.subject} ${result.version}. Verdict is based on absence of failure, not confirmed safety. Use POST /api/outcome after the action runs to teach the guard.`;
    return { ...result, evidenceSummary };
  });

  app.post('/api/outcome', async (req, reply) => {
    const parsed = parseGuardOutcome(req.body);
    if ('error' in parsed) return reply.code(422).send({ error: parsed.error });
    const idem = readIdempotencyKey(req.headers as Record<string, unknown>);
    if (idem && 'error' in idem) return reply.code(422).send({ error: idem.error });
    const operation = 'POST /api/outcome';
    const idemKey = idem?.key ?? null;
    const dedupeToken = idemKey ? `${ctx.approvalScope}:${operation}:${idemKey}` : undefined;
    if (idemKey) {
      const claim = await claimIdem(ctx.approvalScope, operation, idemKey, hashRequest(parsed.value));
      if (claim.state === 'replay') {
        reply.header('idempotent-replayed', 'true');
        return reply.code(claim.status ?? 200).send(claim.body);
      }
      if (claim.state === 'conflict') return reply.code(409).send({ error: 'Idempotency-Key was already used for a different request' });
      if (claim.state === 'processing') {
        reply.header('retry-after', '1');
        return reply.code(409).send({ error: 'A request with this Idempotency-Key is still processing; retry shortly' });
      }
    }
    let redacted: number;
    try {
      ({ redacted } = await ctx.agent.recordAction(parsed.value, dedupeToken));
    } catch (err) {
      if (idemKey) await releaseIdem(ctx.approvalScope, operation, idemKey).catch(() => undefined);
      return reply.code(503).send({ error: `The outcome could not be stored durably: ${err instanceof Error ? err.message : String(err)}` });
    }
    const response = { ok: true, redacted };
    if (idemKey) {
      // Completion failure leaves the claim in 'processing'; the lease reclaims
      // it later, and the dedupe token keeps the durable outcome single.
      await completeIdem(ctx.approvalScope, operation, idemKey, 200, response);
    }
    return response;
  });

  // ── Alert ingestion: turn a real webhook payload (Alertmanager, PagerDuty or
  //    our generic template) into an incident and decide it, so an inbound
  //    alert drives a decision without a human re-typing the incident. ─────────
  app.get('/api/ingest/samples', async () => ({ samples: INGEST_SAMPLES }));

  app.post('/api/ingest/:source', async (req, reply) => {
    const source = (req.params as { source?: string }).source ?? '';
    if (!INGEST_SOURCES.has(source as IngestSource)) return reply.code(404).send({ error: 'unknown ingest source' });

    // HMAC-signed requests authenticate themselves; otherwise fall back to the
    // operator session (or the open public-demo sandbox).
    const rawBody = (req as unknown as { rawBody?: string }).rawBody ?? '';
    const header = req.headers['x-relapse-signature'];
    const signature = Array.isArray(header) ? header[0] : header;
    const signed = verifyIngestSignature(config.ingest.secret, rawBody, signature);
    if (config.ingest.secret && !signed) return reply.code(401).send({ error: 'invalid or missing x-relapse-signature' });
    if (!signed && !publicDemo && (!config.auth.enabled || !isAuthenticated(req))) {
      return reply.code(config.auth.enabled ? 401 : 503).send({ error: 'operator authentication required' });
    }
    const origin = req.headers.origin;
    if (origin) {
      try {
        if (new URL(origin).host !== req.headers.host) return reply.code(403).send({ error: 'cross-origin request denied' });
      } catch {
        return reply.code(403).send({ error: 'invalid request origin' });
      }
    }

    const mapped = mapIngest(source as IngestSource, req.body);
    if ('error' in mapped) return reply.code(422).send({ error: mapped.error });

    const spec: IncidentSpec = { serviceId: mapped.value.serviceId, signatureId: mapped.value.signatureId, version: mapped.value.version };
    const { off, on } = await ctx.runExclusive(async () => {
      const offRuntime = { agent: ctx.agent, failed: new Set<string>(), index: ctx.session.index + 1 };
      const off = await runIncident(offRuntime, spec, false);
      const onRuntime = { agent: ctx.agent, failed: ctx.session.failed, index: ctx.session.index + 1 };
      // An inbound alert records the incident and gives a recommendation, but
      // the catalog simulator's answer is NOT a verified outcome. Only the
      // caller's real result via POST /api/outcome may ban or promote an action.
      const on = await runIncident(onRuntime, spec, true, undefined, undefined, false);

      ctx.session.index += 1;
      ctx.session.add(on);
      await ctx.persistSession();
      return { off, on };
    });

    const query = (req.query ?? {}) as { adapter?: string };
    const adapter = typeof query.adapter === 'string' && isActionAdapter(query.adapter) ? query.adapter : 'simulated';
    return {
      source,
      mapping: mapped.value,
      adapter: planAction(adapter, on.decision.action, on.incident),
      off,
      on,
      metrics: ctx.session.metrics,
      memoryMode: memoryMode(),
    };
  });

  // ── Action adapters: how a chosen remediation would be carried out. ──────────
  app.get('/api/actions/adapters', async () => ({ adapters: listActionAdapters() }));

  // ── The coding-agent demo: a real agent loop that patches a failing test
  //    suite, told twice — once stateless, once asking Agent Guard before every
  //    patch. The recorded run is what the console replays when no model key is
  //    configured; the streamed run is a live re-run against the same fixtures. ──
  app.get('/api/coding/recording', async (_req, reply) => {
    const recording = loadRecording();
    if (!recording) return reply.code(404).send({ error: 'no coding-agent run has been recorded on this deployment yet' });
    return { recorded: true, file: basename(recording.path), demo: recording.demo };
  });

  app.post('/api/coding/demo', async (req, reply) => {
    const body = (req.body ?? {}) as { repos?: unknown; sessions?: unknown };
    if (process.env.RELAPSE_BENCHMARK !== '1') {
      const now = Date.now();
      const client = clientIdentity(req);
      const recent = (codingRequests.get(client) ?? []).filter((timestamp) => now - timestamp < 10 * 60_000);
      const globalRecent = (codingRequests.get('__global__') ?? []).filter((timestamp) => now - timestamp < 10 * 60_000);
      if (recent.length >= 3 || globalRecent.length >= 20) {
        reply.header('retry-after', '600');
        return reply.code(429).send({ error: 'coding demo limit reached; retry in ten minutes' });
      }
      recent.push(now);
      globalRecent.push(now);
      codingRequests.set(client, recent);
      codingRequests.set('__global__', globalRecent);
      if (codingRequests.size > 5000) {
        for (const [key, timestamps] of codingRequests) if (key !== '__global__' && !timestamps.some((timestamp) => now - timestamp < 10 * 60_000)) codingRequests.delete(key);
      }
    }

    const all = loadRepos();
    const selected = Array.isArray(body.repos)
      ? all.filter((entry) => (body.repos as unknown[]).includes(entry.repo.id))
      : all;
    if (selected.length === 0) return reply.code(422).send({ error: 'unknown or empty repository selection' });
    const sessions = typeof body.sessions === 'number' && Number.isInteger(body.sessions) ? Math.min(Math.max(body.sessions, 1), 3) : 2;

    const res = reply.raw;
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

    try {
      // A fresh agent per run, so the guarded arm's memory is scoped to this run
      // and never leaks into the operator bank or another visitor's sandbox.
      const agent = new Relapse({ bank: `relapse-coding-${randomBytes(5).toString('hex')}`, memory: getMemory(), ledger: new Ledger() });
      await runCodingDemo({
        agent,
        repos: selected,
        sessions,
        onEvent: (event) => send(event.type, event),
      });
    } catch (err) {
      send('error', { message: err instanceof Error ? err.message : String(err) });
    } finally {
      res.end();
    }
    return reply;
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
          provenance: { recordedBy: 'hindsight', source: 'ingest' as const, redactions: 0 },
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

  // ── Memory lifecycle: which beliefs are still fresh, which contradict, and
  //    who recorded each one. The honesty layer over the exact ledger. The
  //    freshness window defaults to the policy TTL unless the env overrides it. ─
  app.get('/api/lifecycle', async () =>
    buildLifecycle(ctx.ledger.all(), { decayDays: decayDaysFromEnv(process.env, ctx.policy.defaults.ttlDays), reverified: ctx.ledger.reverifications() }),
  );

  app.post('/api/lifecycle/reverify', async (req, reply) => {
    const body = (req.body ?? {}) as { id?: unknown };
    if (typeof body.id !== 'string' || !body.id.trim()) return reply.code(422).send({ error: 'provide a ledger row id to re-verify' });
    if (!ctx.ledger.reverify(body.id)) return reply.code(404).send({ error: `no ledger row ${body.id}` });
    return { ok: true, id: body.id };
  });

  // ── The weekly digest and service reliability scorecard. Every figure is a
  //    count over retained outcomes or a published benchmark total — assembled
  //    from the ledger, the lifecycle, and the committed RepeatBench run. ──────
  const digestOf = () =>
    buildDigest({
      rows: ctx.ledger.all(),
      reverified: ctx.ledger.reverifications(),
      leaderboard: loadLeaderboard(),
      memoryMode: memoryMode(),
    });

  app.get('/api/digest', async () => {
    const digest = digestOf();
    return { digest, markdown: renderDigestMarkdown(digest), slackText: slackText(digest) };
  });

  // ── The optional Slack post. Nothing is sent unless the operator configures a
  //    webhook; otherwise this is a dry run that returns exactly what it would
  //    post, so the feature is demonstrable with no credentials. ──────────────
  app.post('/api/digest/slack', async () => {
    const text = slackText(digestOf());
    const webhook = process.env.RELAPSE_SLACK_WEBHOOK;
    if (!webhook) return { posted: false, webhookConfigured: false, reason: 'set RELAPSE_SLACK_WEBHOOK to enable posting', text };
    try {
      const res = await fetch(webhook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
      return { posted: res.ok, webhookConfigured: true, status: res.status, text };
    } catch (err) {
      return { posted: false, webhookConfigured: true, reason: err instanceof Error ? err.message : String(err), text };
    }
  });

  // ── Policy as code: the active rules the guard enforces, and where they came
  //    from. Read-only and non-sensitive, so the Settings page can render them. ─
  app.get('/api/policy', async () => ctx.policy);

  // ── The human approval queue: escalations that need a person. Approving or
  //    denying retains the decision and approver as a human attestation. With
  //    PostgreSQL online the queue is durable and isolated per approval scope. ─
  app.get('/api/approvals', async (_req, reply) => {
    if (!ctx.database?.ready) return { pending: ctx.approvals.pending(), entries: ctx.approvals.list(), durable: false };
    try {
      const entries = await ctx.database.listApprovals(ctx.approvalScope);
      return { pending: entries.filter((entry) => entry.status === 'pending'), entries, durable: true };
    } catch (err) {
      return reply.code(503).send({ error: `The approval store is unavailable: ${err instanceof Error ? err.message : String(err)}` });
    }
  });

  app.post('/api/approvals/decide', async (req, reply) => {
    const body = (req.body ?? {}) as { id?: unknown; decision?: unknown; approver?: unknown; reason?: unknown };
    const id = typeof body.id === 'string' ? body.id.trim() : '';
    const decision = body.decision === 'approve' || body.decision === 'deny' ? body.decision : null;
    const approver = typeof body.approver === 'string' ? body.approver.trim() : '';
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!id) return reply.code(422).send({ error: 'provide the approval id to decide' });
    if (!decision) return reply.code(422).send({ error: "decision must be 'approve' or 'deny'" });
    if (!approver || approver.length > 200) return reply.code(422).send({ error: 'provide the approver identity (1-200 characters)' });
    if (!reason || reason.length > 2000) return reply.code(422).send({ error: 'a reason of 1-2000 characters is required' });

    let result: { ok: true; entry: ApprovalEntry } | { ok: false; error: string };
    try {
      result = ctx.database?.ready
        ? await ctx.database.decideApproval(id, { decision, approver, reason }, ctx.approvalScope)
        : ctx.approvals.decide(id, { decision, approver, reason });
    } catch (err) {
      return reply.code(503).send({ error: `The approval store is unavailable: ${err instanceof Error ? err.message : String(err)}` });
    }
    if (!result.ok) {
      const message = result.error === 'not-found' ? `no approval ${id}` : `approval ${id} was already decided or expired`;
      return reply.code(result.error === 'not-found' ? 404 : 409).send({ error: message });
    }
    const entry = result.entry;
    if (ctx.database?.ready) {
      try {
        await ctx.database.recordAudit({
          actorType: 'user',
          action: `approval.${entry.status}`,
          resourceType: 'approval',
          resourceId: entry.id,
          event: { subject: entry.subject, version: entry.version, signature: entry.signature, action: entry.action, rule: entry.rule, decidedBy: approver, reason },
        });
      } catch (err) {
        console.error('[postgres] approval audit write failed', err instanceof Error ? err.message : String(err));
      }
    }
    // The decision is retained as a human attestation (an assertion), never a
    // fabricated verified outcome: it records that a person looked, not that the
    // action worked. The trust order still refuses to let it move a verdict alone.
    await ctx.agent.teach(entry.subject, `Operator ${approver} ${entry.status} "${entry.action}" on ${entry.subject} ${entry.version} (${entry.rule}): ${reason}`);
    return { ok: true, entry };
  });

  app.post('/api/approvals/revoke', async (req, reply) => {
    const body = (req.body ?? {}) as { id?: unknown; approver?: unknown; reason?: unknown };
    const id = typeof body.id === 'string' ? body.id.trim() : '';
    const approver = typeof body.approver === 'string' ? body.approver.trim() : '';
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!id) return reply.code(422).send({ error: 'provide the approval id to revoke' });
    if (!approver || approver.length > 200) return reply.code(422).send({ error: 'provide the approver identity (1-200 characters)' });
    if (!reason || reason.length > 2000) return reply.code(422).send({ error: 'a reason of 1-2000 characters is required' });
    let result: { ok: true; entry: ApprovalEntry } | { ok: false; error: string };
    try {
      result = ctx.database?.ready
        ? await ctx.database.revokeApproval(id, { approver, reason }, ctx.approvalScope)
        : ctx.approvals.revoke(id, { approver, reason });
    } catch (err) {
      return reply.code(503).send({ error: `The approval store is unavailable: ${err instanceof Error ? err.message : String(err)}` });
    }
    if (!result.ok) {
      const message = result.error === 'not-found' ? `no approval ${id}` : `approval ${id} is already decided, consumed or revoked`;
      return reply.code(result.error === 'not-found' ? 404 : 409).send({ error: message });
    }
    if (ctx.database?.ready) {
      await ctx.database.recordAudit({
        actorType: 'user', action: 'approval.revoked', resourceType: 'approval', resourceId: result.entry.id,
        event: { subject: result.entry.subject, action: result.entry.action, revokedBy: approver, reason },
      }).catch((err: unknown) => console.error('[postgres] approval audit write failed', err instanceof Error ? err.message : String(err)));
    }
    return { ok: true, entry: result.entry };
  });

  // ── Execution boundary. Relapse never runs real remediation; this route only
  //    authorizes a SIMULATED execution and consumes the approval exactly once.
  app.post('/api/execute', async (req, reply) => {
    if (!rateLimit(req, reply)) return reply;
    const body = (req.body ?? {}) as { approvalId?: unknown; subject?: unknown; version?: unknown; signature?: unknown; action?: unknown; adapter?: unknown };
    const approvalId = typeof body.approvalId === 'string' ? body.approvalId.trim() : '';
    const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
    const version = typeof body.version === 'string' ? body.version.trim() : '';
    const signature = typeof body.signature === 'string' ? body.signature.trim() : '';
    const action = typeof body.action === 'string' ? body.action.trim() : '';
    if (!approvalId) return reply.code(422).send({ error: 'provide the approvalId that authorizes this execution' });
    if (!subject || !version || !signature || !action) return reply.code(422).send({ error: 'subject, version, signature and action are required to match the approval' });
    const query = (req.query ?? {}) as { adapter?: string };
    const adapter = typeof body.adapter === 'string' ? body.adapter : typeof query.adapter === 'string' ? query.adapter : 'simulated';
    if (!isActionAdapter(adapter)) return reply.code(422).send({ error: 'unknown action adapter' });
    const executionId = `exec_${randomBytes(8).toString('hex')}`;
    let result: { ok: true; entry: ApprovalEntry } | { ok: false; error: string };
    try {
      result = ctx.database?.ready
        ? await ctx.database.authorizeExecution(approvalId, { subject, version, signature, action }, executionId, ctx.approvalScope)
        : ctx.approvals.authorizeExecution(approvalId, { subject, version, signature, action }, executionId);
    } catch (err) {
      return reply.code(503).send({ error: `The approval store is unavailable: ${err instanceof Error ? err.message : String(err)}` });
    }
    if (!result.ok) {
      const messages: Record<string, string> = {
        'not-found': `no approval ${approvalId}`,
        expired: `approval ${approvalId} has expired`,
        'not-approved': `approval ${approvalId} is not approved`,
        'already-consumed': `approval ${approvalId} was already used for one execution`,
        mismatch: 'the execution request does not match the approved subject, version, signature and action',
      };
      return reply.code(result.error === 'not-found' ? 404 : 409).send({ error: messages[result.error] ?? `approval ${approvalId} cannot authorize this execution` });
    }
    const plan = planAction(adapter, action, { serviceId: subject, signatureId: signature, version, symptom: signature });
    if (ctx.database?.ready) {
      await ctx.database.recordAudit({
        actorType: 'agent', action: 'execution.simulated', resourceType: 'approval', resourceId: approvalId,
        requestId: executionId, event: { subject, version, signature, action, adapter, simulated: true },
      }).catch((err: unknown) => console.error('[postgres] execution audit write failed', err instanceof Error ? err.message : String(err)));
    }
    return { ok: true, simulated: true, executionId, approval: result.entry, plan };
  });

  // ── Operator-only durable history: incidents, timelines and audit events. ────
  const operatorOnly = (request: { headers: { cookie?: string } }): boolean => !publicDemo || isAuthenticated(request);

  app.get('/api/incidents', async (request, reply) => {
    if (!operatorOnly(request)) return reply.code(403).send({ error: 'incident history is available to the operator only' });
    const query = (request.query ?? {}) as { limit?: string };
    const limit = Number.parseInt(query.limit ?? '50', 10) || 50;
    if (!ctx.database?.ready) return { incidents: [], durable: false, note: 'PostgreSQL is not online; incident history is not persisted.' };
    try {
      return { incidents: await ctx.database.listIncidents(limit), durable: true };
    } catch (err) {
      return reply.code(503).send({ error: `Incident history is unavailable: ${err instanceof Error ? err.message : String(err)}` });
    }
  });

  app.get('/api/incidents/:id', async (request, reply) => {
    if (!operatorOnly(request)) return reply.code(403).send({ error: 'incident history is available to the operator only' });
    if (!ctx.database?.ready) return reply.code(503).send({ error: 'PostgreSQL is not online; incident history is not persisted.' });
    const id = (request.params as { id?: string }).id ?? '';
    try {
      const timeline = await ctx.database.getIncidentTimeline(id);
      if (!timeline) return reply.code(404).send({ error: `no incident ${id}` });
      return timeline;
    } catch (err) {
      return reply.code(503).send({ error: `Incident timeline is unavailable: ${err instanceof Error ? err.message : String(err)}` });
    }
  });

  app.get('/api/audit', async (request, reply) => {
    if (!operatorOnly(request)) return reply.code(403).send({ error: 'the audit log is available to the operator only' });
    const query = (request.query ?? {}) as { limit?: string };
    const limit = Number.parseInt(query.limit ?? '100', 10) || 100;
    if (!ctx.database?.ready) return { events: [], durable: false, note: 'PostgreSQL is not online; audit events are not persisted.' };
    try {
      return { events: await ctx.database.listAudit(limit), durable: true };
    } catch (err) {
      return reply.code(503).send({ error: `The audit log is unavailable: ${err instanceof Error ? err.message : String(err)}` });
    }
  });

  app.get('/api/session', async () => ({
    results: ctx.session.results,
    metrics: ctx.session.metrics,
    /**
     * A note for first-time callers: results are scoped to the visitor sandbox
     * associated with the relapse_visitor cookie on this request. If no incidents
     * have been run in this sandbox yet, results and metrics will be empty. Run
     * POST /api/incident or POST /api/demo/run to populate the session, then
     * call this endpoint again with the same cookie to retrieve the history.
     */
    note: ctx.session.results.length === 0
      ? 'No incidents in this sandbox yet. Run POST /api/incident or POST /api/demo/run to populate your session.'
      : undefined,
  }));

  // ── Scenario rate limits, shared by the synchronous route and job starts. ────
  const checkScenarioLimit = (request: FastifyRequest, reply: FastifyReply): boolean => {
    if (process.env.RELAPSE_BENCHMARK === '1') return true;
    const now = Date.now();
    const client = clientIdentity(request);
    const recent = (scenarioRequests.get(client) ?? []).filter((timestamp) => now - timestamp < 10 * 60_000);
    const globalRecent = (scenarioRequests.get('__global__') ?? []).filter((timestamp) => now - timestamp < 10 * 60_000);
    if (recent.length >= 5 || globalRecent.length >= 40) {
      reply.header('retry-after', '600');
      reply.code(429).send({ error: 'public scenario limit reached; retry in ten minutes' });
      return false;
    }
    recent.push(now);
    globalRecent.push(now);
    scenarioRequests.set(client, recent);
    scenarioRequests.set('__global__', globalRecent);
    if (scenarioRequests.size > 5000) {
      for (const [key, timestamps] of scenarioRequests) if (key !== '__global__' && !timestamps.some((timestamp) => now - timestamp < 10 * 60_000)) scenarioRequests.delete(key);
    }
    return true;
  };
  const checkDemoLimit = (request: FastifyRequest, reply: FastifyReply): boolean => {
    const now = Date.now();
    const client = clientIdentity(request);
    const recent = (demoRequests.get(client) ?? []).filter((timestamp) => now - timestamp < 10 * 60_000);
    const globalRecent = (demoRequests.get('__global__') ?? []).filter((timestamp) => now - timestamp < 10 * 60_000);
    if (recent.length >= 6 || globalRecent.length >= 60) {
      reply.header('retry-after', '600');
      reply.code(429).send({ error: 'demo limit reached; retry in ten minutes' });
      return false;
    }
    recent.push(now);
    globalRecent.push(now);
    demoRequests.set(client, recent);
    demoRequests.set('__global__', globalRecent);
    if (demoRequests.size > 5000) {
      for (const [key, timestamps] of demoRequests) if (key !== '__global__' && !timestamps.some((timestamp) => now - timestamp < 10 * 60_000)) demoRequests.delete(key);
    }
    return true;
  };

  // ── Resumable scenario jobs: start, poll, or stream progress. ────────────────
  const scenarioJobs = new Map<string, ScenarioJob>();
  const pruneScenarioJobs = () => {
    const now = Date.now();
    for (const [id, job] of scenarioJobs) if (job.finishedAt && now - job.finishedAt > SCENARIO_JOB_TTL_MS) scenarioJobs.delete(id);
    if (scenarioJobs.size >= SCENARIO_JOB_LIMIT) {
      for (const [id, job] of scenarioJobs) {
        if (job.finishedAt) scenarioJobs.delete(id);
        if (scenarioJobs.size < SCENARIO_JOB_LIMIT) break;
      }
    }
  };
  const jobSnapshot = (job: ScenarioJob) => ({
    id: job.id,
    scenarioId: job.scenarioId,
    scenarioName: job.scenarioName,
    demo: job.demo,
    state: job.state,
    total: job.total,
    progress: job.progress,
    firstDecisionMs: job.firstDecisionMs ?? null,
    timing: job.timing.report((job.finishedAt ?? Date.now()) - job.createdAt),
    createdAt: job.createdAt,
    finishedAt: job.finishedAt ?? null,
    error: job.error ?? null,
    result: job.state === 'done' ? job.result : undefined,
  });
  const findJob = (request: FastifyRequest): ScenarioJob | null => {
    const id = (request.params as { id?: string }).id ?? '';
    const job = scenarioJobs.get(id);
    // A job is visible only to the operator or visitor that started it.
    if (!job || job.owner !== ctx.approvalScope) return null;
    return job;
  };
  const startScenarioJob = (scenario: ScenarioDef, deps: { memory: MemoryBackend; baseBank: string }, demo: boolean): ScenarioJob => {
    pruneScenarioJobs();
    const job: ScenarioJob = {
      id: `scj_${randomBytes(12).toString('hex')}`,
      scenarioId: scenario.id,
      scenarioName: scenario.name,
      owner: ctx.approvalScope,
      demo,
      total: scenario.timeline.length,
      state: 'running',
      progress: { phase: 'without-memory', completed: 0, total: scenario.timeline.length },
      timing: newTiming(),
      createdAt: Date.now(),
      progressLog: [],
      listeners: new Set(),
    };
    scenarioJobs.set(job.id, job);
    const emit = (event: string, data: unknown) => {
      for (const listener of job.listeners) listener(event, data);
    };
    void runWithTiming(job.timing, () => runScenario(deps, scenario, (progress: ScenarioProgress) => {
      if (job.firstDecisionMs === undefined) job.firstDecisionMs = Date.now() - job.createdAt;
      job.progress = {
        phase: progress.phase,
        completed: progress.completed,
        total: progress.total,
        serviceId: progress.serviceId,
        signatureId: progress.signatureId,
        version: progress.version,
        decision: progress.decision,
      };
      const snapshot = jobSnapshot(job);
      job.progressLog.push(snapshot);
      if (job.progressLog.length > 200) job.progressLog.shift();
      emit('progress', snapshot);
    }))
      .then((result) => {
        job.result = { ...result, simulated: true, ...(demo ? { demo: true } : {}) };
        job.state = 'done';
        job.finishedAt = Date.now();
        emit('done', jobSnapshot(job));
        job.listeners.clear();
      })
      .catch((error: unknown) => {
        job.state = 'error';
        job.error = error instanceof Error ? error.message : String(error);
        job.finishedAt = Date.now();
        emit('error', jobSnapshot(job));
        job.listeners.clear();
      });
    return job;
  };

  // ── Run a full scripted scenario (fresh memory bank each run). ───────────────
  app.post('/api/scenario', async (req, reply) => {
    const body = req.body as { id?: string };
    const scenario = scenarioById(body?.id ?? '');
    if (!scenario) return reply.code(422).send({ error: 'unknown scenario' });
    if (!checkScenarioLimit(req, reply)) return reply;
    const run = await runScenario({ memory: ctx.memory, baseBank: ctx.bank }, scenario);
    return { ...run, simulated: true };
  });

  // Start the same run as a background job. Returns at once; the client follows
  // GET /api/scenario/jobs/:id or the /events stream and resumes after a reload.
  app.post('/api/scenario/jobs', async (req, reply) => {
    const body = req.body as { id?: unknown };
    const scenario = scenarioById(typeof body?.id === 'string' ? body.id : '');
    if (!scenario) return reply.code(422).send({ error: 'unknown scenario' });
    if (!checkScenarioLimit(req, reply)) return reply;
    const job = startScenarioJob(scenario, { memory: ctx.memory, baseBank: ctx.bank }, false);
    reply.code(202);
    return jobSnapshot(job);
  });

  // ── Recorded Watch Story walkthrough (real responses captured once from a
  //    live deployment; replay makes no API calls and is labelled recorded). ─────
  app.get('/api/tour/recording', async (_req, reply) => {
    const found = loadTourRecording();
    if (!found) return reply.code(404).send({ error: 'no tour walkthrough has been recorded on this deployment yet' });
    return { ...found.recording, file: tourRecordingFile(found.path) };
  });

  // ── Recorded real-world experiment reports (checkout-api, payments-gateway).
  //    These are the saved JSON reports of actual runs. The console replays
  //    them as a labelled recorded walkthrough and makes no live calls. ───────
  app.get('/api/experiments/:name', async (req, reply) => {
    const name = (req.params as { name?: string }).name ?? '';
    const prefix = name === 'checkout' ? 'checkout' : name === 'payment' ? 'payment' : null;
    if (!prefix) return reply.code(404).send({ error: 'unknown experiment' });
    const report = loadExperiment(prefix);
    if (!report) return reply.code(404).send({ error: `no saved ${name} experiment report is available on this deployment` });
    return report;
  });

  app.get('/api/scenario/jobs/:id', async (req, reply) => {
    const job = findJob(req);
    if (!job) return reply.code(404).send({ error: 'scenario job not found' });
    return jobSnapshot(job);
  });

  app.get('/api/scenario/jobs/:id/events', async (req, reply) => {
    const job = findJob(req);
    if (!job) return reply.code(404).send({ error: 'scenario job not found' });
    const raw = reply.raw;
    raw.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    const send = (event: string, data: unknown) => {
      if (raw.writableEnded) return;
      raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    const heartbeat = setInterval(() => {
      if (!raw.writableEnded) raw.write(': keep-alive\n\n');
    }, 10_000);
    const listener = (event: string, data: unknown) => {
      send(event, data);
      if (event === 'done' || event === 'error') finish();
    };
    const finish = () => {
      clearInterval(heartbeat);
      job.listeners.delete(listener);
      if (!raw.writableEnded) raw.end();
    };
    req.raw.on('close', () => {
      clearInterval(heartbeat);
      job.listeners.delete(listener);
    });
    send('state', jobSnapshot(job));
    for (const entry of job.progressLog) send('progress', entry);
    if (job.state === 'running') {
      job.listeners.add(listener);
    } else {
      if (job.state === 'done') send('done', jobSnapshot(job));
      else send('error', jobSnapshot(job));
      finish();
    }
    return reply;
  });

  // ── Public, sandboxed live demo (no sign-in). Each run gets an ephemeral,
  //    isolated memory bank and never touches the operator session, so the
  //    marketing site can offer a real experience without weakening the gate. ──
  app.post('/api/demo/run', async (req, reply) => {
    const body = req.body as { scenarioId?: string };
    const scenario = scenarioById(body?.scenarioId ?? '');
    if (!scenario || !PUBLIC_DEMO_SCENARIOS.has(scenario.id)) return reply.code(422).send({ error: 'unknown demo scenario' });
    if (!checkDemoLimit(req, reply)) return reply;
    const sandbox = new Context({ sandbox: { memory: root.memory, visitor: `demo-${randomBytes(8).toString('hex')}` } });
    const run = await runScenario({ memory: sandbox.memory, baseBank: sandbox.bank }, scenario);
    return { ...run, demo: true };
  });

  // Same demo run as a resumable background job, so the public demo page does
  // not hit the proxy's response timeout either.
  app.post('/api/demo/jobs', async (req, reply) => {
    const body = req.body as { scenarioId?: unknown };
    const scenario = scenarioById(typeof body?.scenarioId === 'string' ? body.scenarioId : '');
    if (!scenario || !PUBLIC_DEMO_SCENARIOS.has(scenario.id)) return reply.code(422).send({ error: 'unknown demo scenario' });
    if (!checkDemoLimit(req, reply)) return reply;
    const sandbox = new Context({ sandbox: { memory: root.memory, visitor: `demo-${randomBytes(8).toString('hex')}` } });
    const job = startScenarioJob(scenario, { memory: sandbox.memory, baseBank: sandbox.bank }, true);
    reply.code(202);
    return jobSnapshot(job);
  });

  // ── "Start fresh" for one visitor: drop their sandbox so the next request
  //    rebuilds it against a clean bank. Only ever touches the caller, and
  //    clears the persisted session so the reset survives a restart. ────────────
  app.post('/api/demo/fresh', async (request) => {
    const visitor = cookieValue(request.headers.cookie, 'relapse_visitor');
    let reset = false;
    if (visitor && sandboxes.has(visitor)) {
      await ctx.clearPersistedSession();
      sandboxes.delete(visitor);
      reset = true;
    }
    return { ok: true, fresh: true, reset };
  });

  app.post('/api/reset', async () => {
    await ctx.runExclusive(async () => {
      ctx.reset();
      await ctx.persistSession();
    });
    return { ok: true, bank: ctx.bank };
  });

  // ── Agent Guard over the Model Context Protocol. The same four tools the
  //    stdio bridge exposes, served remotely at /mcp so any MCP client can
  //    attach. Sessions are stateful, so guard → record shares one memory. ──
  mountMcpHttp(app, {
    publicDemo,
    isAuthorized: isAuthenticated,
    resolveContext: () => scope.getStore() ?? root,
  });

  // ── Serve the built SPA in production. ──────────────────────────────────────
  const hasWebDist = existsSync(webDist);
  if (hasWebDist) {
    await app.register(fastifyStatic, { root: webDist, wildcard: false });
  }
  // Unknown /api/ routes must always return the JSON error envelope, also when
  // the SPA has not been built yet (for example during server unit tests).
  app.setNotFoundHandler((req: { url: string }, reply: FastifyReply) => {
    const path = req.url.split('?')[0] ?? '';
    if (path.startsWith('/api/')) return reply.code(404).send({ error: 'not found' });
    // A missing hashed asset or file must be a real 404, never the HTML
    // shell: serving HTML as a module or stylesheet breaks the whole page.
    if (!hasWebDist || path.startsWith('/assets/') || /\.[a-z0-9]+$/i.test(path)) {
      return reply.code(404).type('text/plain').send('not found');
    }
    return reply.sendFile('index.html');
  });

  return app;
}
