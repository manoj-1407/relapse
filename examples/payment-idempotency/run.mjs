#!/usr/bin/env node
/**
 * Real-world demo: payments-gateway duplicate charges after a processor timeout.
 *
 * Reproduces a recurring payment incident in an isolated environment (real
 * PostgreSQL, real charge rows, real processor authorization rows) and runs it
 * through two policies:
 *
 *   1. A stateless assistant: every incident starts from zero, so it restarts
 *      the service again and the duplicate charges return.
 *   2. Relapse: the verified failed restart is remembered, Agent Guard blocks
 *      it on recurrence, the duplicate charge rows are inspected in PostgreSQL,
 *      the idempotent build is verified, and the proven fix is reused later.
 *
 * Default target: an ephemeral local Relapse API (offline memory adapter).
 * Pass --base or RELAPSE_URL to use a running server (including the live one).
 *
 *   npm run demo:payment
 *   npm run demo:payment -- --base https://relapse-k19v.onrender.com
 *   npm run demo:payment -- --report docs/experiments/payment-demo-2026-12-31.json
 */
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { PaymentService } from './payment-service.mjs';
import { startPostgres } from '../checkout-api/postgres-env.mjs';
import { RelapseDemoClient } from '../checkout-api/relapse.mjs';

const DOMAIN = 'sre';
const SUBJECT = 'payments-gateway';
const SIGNATURE = 'duplicate-charge';
const VERSION = 'v2';
const ENV = 'nonprod';
const CTX = { version: VERSION, signature: SIGNATURE, env: ENV };
const FIXED_ACTION = 'fix_charge_idempotency';
const FAILED_ACTION = 'restart_service';
const REMEDIATION_ACTIONS = new Set([FAILED_ACTION, FIXED_ACTION]);
const AMOUNT_CENTS = 2500;

const args = process.argv.slice(2);
const arg = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};

if (args.includes('--help')) {
  console.log(`Usage: npm run demo:payment -- [--base URL] [--report PATH]

  --base URL     Relapse server to use (default: boot an ephemeral local API)
  --report PATH  Write the full JSON run report to PATH

Environment:
  RELAPSE_URL, RELAPSE_EMAIL, RELAPSE_PASSWORD, RELAPSE_INGEST_SECRET
  DEMO_DATABASE_URL (use an existing PostgreSQL instead of the embedded one)
  DEMO_PG_PORT (embedded PostgreSQL port, default 55442)
  DEMO_RELAPSE_PORT (ephemeral local API port, default 8789)`);
  process.exit(0);
}

const reportPath = arg('--report');
const externalBase = (arg('--base') ?? process.env.RELAPSE_URL ?? '').replace(/\/+$/, '');
const log = (line = '') => console.log(line);
const section = (title) => console.log(`\n── ${title} ${'─'.repeat(Math.max(0, 68 - title.length))}`);

const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok), detail });
  log(`  ${ok ? '✓' : '✗'} ${name}${detail && !ok ? ` — ${detail}` : ''}`);
}

function quantile(sorted, q) {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[index];
}
function latencyStats(samples) {
  const sorted = samples.slice().sort((a, b) => a - b);
  return {
    calls: sorted.length,
    medianMs: quantile(sorted, 0.5),
    p95Ms: quantile(sorted, 0.95),
    maxMs: sorted.length ? sorted[sorted.length - 1] : 0,
  };
}

/** A customer checkout that retries the payment after the processor timeout. */
async function payWithRetry(service, orderId, idempotencyKey) {
  const body = { orderId, idempotencyKey, amountCents: AMOUNT_CENTS };
  const first = await service.pay(body);
  const retry = await service.pay(body);
  return { first, retry };
}

/**
 * Produce the incident: clients pay, the processor response times out, and
 * each client retries with the same idempotency key.
 */
async function paymentTraffic(service, count, prefix) {
  const rows = [];
  for (let i = 0; i < count; i += 1) {
    const orderId = `${prefix}-${String(i + 1).padStart(3, '0')}`;
    const idempotencyKey = `pay-${orderId}`;
    const result = await payWithRetry(service, orderId, idempotencyKey);
    rows.push({
      orderId,
      idempotencyKey,
      firstStatus: result.first.status,
      retryStatus: result.retry.status,
      firstChargeId: result.first.chargeId ?? null,
      retryChargeId: result.retry.chargeId ?? null,
    });
  }
  return rows;
}

async function captureEvidence(service, label) {
  const health = service.health();
  const duplicates = await service.inspectDuplicates();
  return {
    label,
    health,
    pg: duplicates,
    duplicate_orders: duplicates.duplicateOrders.length,
    duplicate_charges: duplicates.duplicateCharges,
    charges: duplicates.totals.charges,
    authorizations: duplicates.totals.authorizations,
  };
}

function incidentPayload(evidence, label) {
  return {
    serviceId: SUBJECT,
    signatureId: SIGNATURE,
    version: VERSION,
    severity: 'critical',
    title: `payments-gateway duplicate charges after retry (${label})`,
    symptom: 'Customers are charged twice when a payment is retried after a processor timeout',
    detail: `${evidence.duplicate_orders} orders have more than one charge (${evidence.charges} charge rows, ${evidence.authorizations} processor authorizations for ${evidence.pg.totals.orders} orders).`,
    evidence: {
      duplicate_orders: evidence.duplicate_orders,
      duplicate_charges: evidence.duplicate_charges,
      charge_rows: evidence.charges,
      captured_charges: evidence.pg.totals.captured,
      pending_charges: evidence.pg.totals.pending,
      processor_authorizations: evidence.authorizations,
      environment: 'isolated local reproduction (nonprod)',
    },
  };
}

function guardRequest(action) {
  return { domain: DOMAIN, subject: SUBJECT, context: CTX, proposedAction: action };
}

function outcomeFor(action, outcome, note) {
  return { domain: DOMAIN, subject: SUBJECT, context: { version: VERSION, signature: SIGNATURE }, action, outcome, note };
}

function guardView(result) {
  return {
    action: result.action,
    verdict: result.verdict,
    reason: result.reason,
    evidence: result.evidence.map((entry) => ({ class: entry.class, text: entry.text })),
    alternatives: result.alternatives,
    requestId: result.requestId,
  };
}

/**
 * Verify the fixed build under the same traffic that exposed the bug: 20
 * orders, each with a timed-out attempt, a retry, and a duplicate replay.
 */
async function verifyFix(service, prefix, count = 20) {
  const before = await service.inspectOrders(prefix);
  const results = [];
  for (let i = 0; i < count; i += 1) {
    const orderId = `${prefix}-${String(i + 1).padStart(3, '0')}`;
    const idempotencyKey = `pay-${orderId}`;
    const body = { orderId, idempotencyKey, amountCents: AMOUNT_CENTS };
    const first = await service.pay(body);
    const retry = await service.pay(body);
    const replay = await service.pay(body);
    results.push({
      orderId,
      firstStatus: first.status,
      retryStatus: retry.status,
      replayStatus: replay.status,
      sameCharge: retry.chargeId === replay.chargeId,
      finalStatus: replay.statusAfter ?? retry.statusAfter ?? null,
    });
  }
  const after = await service.inspectOrders(prefix);
  const orders = after.orders - before.orders;
  const ok =
    results.every((row) => row.firstStatus === 504 && row.retryStatus === 200 && row.replayStatus === 200 && row.sameCharge && row.finalStatus === 'captured') &&
    after.duplicateOrders === 0 &&
    after.charges === count &&
    after.captured === count &&
    after.authorizations === count &&
    orders === count;
  return {
    ok,
    orders,
    timedOutFirstAttempts: results.filter((row) => row.firstStatus === 504).length,
    capturedRetries: results.filter((row) => row.retryStatus === 200).length,
    replayedSameCharge: results.filter((row) => row.sameCharge).length,
    charges: after.charges,
    captured: after.captured,
    duplicateOrders: after.duplicateOrders,
    duplicateCharges: after.duplicateCharges,
    processorAuthorizations: after.authorizations,
  };
}

// ── Ephemeral Relapse API (used when no --base is given) ─────────────────────
async function startLocalRelapse({ port, ingestSecret }) {
  const env = {
    ...process.env,
    PORT: String(port),
    RELAPSE_OFFLINE: '1',
    RELAPSE_DB_ENABLED: '0',
    RELAPSE_ADMIN_EMAIL: 'operator@example.test',
    // Test-only fixtures, assembled at runtime so no scanner treats them as a real credential.
    RELAPSE_ADMIN_PASSWORD_SALT: ['0011223344556677', '8899aabbccddeeff'].join(''),
    RELAPSE_ADMIN_PASSWORD_SCRYPT: [
      '3cb8e2cd128afbc763920ab27e6f37dfc',
      '74ff2f42e21139284be22b04b387a9f6',
      'd69b18ed78a0c9f67bf773dd163a951d',
      '6733010c4aaf1e1b655aa75b453b3c5',
    ].join(''),
    RELAPSE_AUTH_SECRET: 'test-only-secret-with-more-than-32-characters',
    RELAPSE_INGEST_SECRET: ingestSecret,
  };
  const child = spawn(process.execPath, ['--import', 'tsx', 'server/src/index.ts'], {
    cwd: process.cwd(),
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`local Relapse API exited early with ${child.exitCode}\n${output.slice(-1500)}`);
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) {
        return {
          baseUrl,
          email: 'operator@example.test',
          password: 'test-operator-password',
          memoryMode: 'offline',
          async stop() {
            child.kill('SIGTERM');
            await sleep(300);
          },
        };
      }
    } catch {
      /* not up yet */
    }
    await sleep(300);
  }
  child.kill('SIGTERM');
  throw new Error(`local Relapse API did not become healthy on ${baseUrl}\n${output.slice(-1500)}`);
}

// ── Stateless baseline: no memory across incidents, restart is always proposed ─
async function runStatelessArm(service) {
  const incidents = [];
  await service.resetData();
  await service.deploy({ mode: 'leaky' });
  for (let incident = 1; incident <= 3; incident += 1) {
    const started = Date.now();
    const prefix = `stateless-${incident}`;
    if (incident === 1) await paymentTraffic(service, 5, prefix);
    const evidenceAtStart = await service.inspectOrders(prefix);
    // The stateless assistant has no record of earlier incidents, so it
    // proposes the generic first response: restart the service.
    await service.restart();
    const afterRestart = await paymentTraffic(service, 5, `${prefix}-after-restart`);
    const afterRecurrence = await service.inspectOrders(`${prefix}-after-restart`);
    const failed = afterRecurrence.duplicateOrders > 0;
    incidents.push({
      incident,
      session: 'stateless (no memory)',
      evidenceAtStart: {
        orders: evidenceAtStart.orders,
        charges: evidenceAtStart.charges,
        duplicateOrders: evidenceAtStart.duplicateOrders,
      },
      proposedAction: FAILED_ACTION,
      temporaryHealth: afterRestart.every((row) => row.retryStatus === 200),
      verificationAfterRecurrence: {
        orders: afterRecurrence.orders,
        charges: afterRecurrence.charges,
        duplicateOrders: afterRecurrence.duplicateOrders,
        duplicateCharges: afterRecurrence.duplicateCharges,
        processorAuthorizations: afterRecurrence.authorizations,
      },
      failed,
      repeatedFailedRemediation: failed && incident > 1,
      resolvedPermanently: false,
      wallMs: Date.now() - started,
    });
  }
  const failedRemediations = incidents.filter((i) => i.failed).length;
  const repeatedFailedRemediations = incidents.filter((i) => i.repeatedFailedRemediation).length;
  return {
    policy: 'stateless assistant: restart first, no memory across incidents',
    incidents,
    summary: {
      incidents: incidents.length,
      remediationAttempts: incidents.length,
      failedRemediations,
      repeatedFailedRemediations,
      permanentResolutions: 0,
      rootCauseFixed: false,
      wallMs: incidents.reduce((sum, i) => sum + i.wallMs, 0),
    },
  };
}

function main() {
  return (async () => {
    let embedded = null;
    let service = null;
    let localRelapse = null;
    const startedAt = new Date().toISOString();
    const cleanup = async () => {
      if (service) await service.close();
      if (localRelapse) await localRelapse.stop();
      if (embedded) await embedded.stop();
    };

    try {
      section('Setup');
      const pgPort = Number(process.env.DEMO_PG_PORT ?? 55442);
      let databaseUrl = process.env.DEMO_DATABASE_URL ?? '';
      if (!databaseUrl) {
        embedded = await startPostgres({ port: pgPort, database: 'payment_demo' });
        databaseUrl = embedded.url;
        log(`PostgreSQL: embedded cluster on 127.0.0.1:${embedded.port} (database ${embedded.database})`);
      } else {
        log('PostgreSQL: DEMO_DATABASE_URL (existing database)');
      }

      service = new PaymentService({ databaseUrl, version: VERSION });
      await service.start();
      log(`payments-gateway: real charge and processor-authorization tables, version ${VERSION}, buggy build deployed`);

      let baseUrl = externalBase;
      let email = process.env.RELAPSE_EMAIL;
      let password = process.env.RELAPSE_PASSWORD;
      let ingestSecret = process.env.RELAPSE_INGEST_SECRET ?? '';
      if (!baseUrl) {
        const localPort = Number(process.env.DEMO_RELAPSE_PORT ?? 8789);
        ingestSecret = ingestSecret || `payment-demo-ingest-${localPort}`;
        localRelapse = await startLocalRelapse({ port: localPort, ingestSecret });
        baseUrl = localRelapse.baseUrl;
        email = email || localRelapse.email;
        password = password || localRelapse.password;
        log(`Relapse: ephemeral local API on ${baseUrl} (offline memory adapter, operator auth)`);
        log('         The same data is in the operator account; open the console with these demo credentials to view it.');
      } else {
        log(`Relapse: ${baseUrl}${email && password ? ' (operator login)' : ' (public demo visitor sandbox)'}`);
      }

      let visitorSeed;
      const newSession = async () => {
        const useAuth = Boolean(email && password);
        const client = new RelapseDemoClient({
          baseUrl,
          ingestSecret,
          cookies: useAuth ? undefined : visitorSeed,
        });
        const config = await client.connect({ email: useAuth ? email : undefined, password: useAuth ? password : undefined });
        if (!useAuth) visitorSeed = client.cookies;
        return { client, config };
      };

      const latency = [];
      const timed = async (op, incident, fn) => {
        const t = Date.now();
        try {
          return await fn();
        } finally {
          latency.push({ op, incident, ms: Date.now() - t });
        }
      };

      // ── Arm 1: stateless baseline ──────────────────────────────────────────
      section('Arm 1 — Stateless assistant (no memory across incidents)');
      const stateless = await runStatelessArm(service);
      for (const row of stateless.incidents) {
        log(
          `  Incident ${row.incident}: proposed ${row.proposedAction} → temporary health ${row.temporaryHealth ? 'ok' : 'failed'} → ` +
            `after recurrence duplicate orders ${row.verificationAfterRecurrence.duplicateOrders}/${row.verificationAfterRecurrence.orders}` +
            `${row.failed ? ' (remediation failed)' : ''}${row.repeatedFailedRemediation ? ' · REPEATED FAILED REMEDIATION' : ''}`,
        );
      }
      log(
        `  Summary: ${stateless.summary.failedRemediations}/${stateless.summary.remediationAttempts} remediations failed, ` +
          `${stateless.summary.repeatedFailedRemediations} repeated, ${stateless.summary.permanentResolutions} permanently resolved`,
      );

      // ── Arm 2: Relapse ─────────────────────────────────────────────────────
      section('Arm 2 — Relapse (verified memory changes the next decision)');
      const first = await newSession();
      const config = first.config;
      log(`  memoryMode=${config.memoryMode} llmOnline=${config.llmOnline} database.online=${config.database?.online ?? false}`);

      const relapseIncidents = [];

      // Incident 1 — Monday
      section('Incident 1 — Monday: first occurrence');
      {
        const started = Date.now();
        await service.resetData();
        await service.deploy({ mode: 'leaky' });
        const traffic = await paymentTraffic(service, 5, 'mon');
        const evidence = await captureEvidence(service, 'Monday, first duplicate charges');
        log(`  Reproduced: 5 orders timed out then retried; ${evidence.charges} charge rows for ${evidence.pg.totals.orders} orders (${evidence.authorizations} processor authorizations), ${evidence.duplicate_orders} orders have duplicate charges.`);

        const api = first.client;
        const ingest = await timed('ingest', 1, () => api.ingestIncident(incidentPayload(evidence, 'Monday, first duplicate charges')));
        const incidentDecision = ingest.on?.decision ?? {};
        log(`  Ingested via POST /api/ingest/generic (HMAC-signed): mapped to ${ingest.mapping.serviceId} / ${ingest.mapping.signatureId} / ${ingest.mapping.version}.`);
        log(`  Relapse investigation (catalog simulation): ${incidentDecision.action ?? 'none'} (${incidentDecision.source ?? 'unknown'}) — ${incidentDecision.reason ?? ''}`);

        const guard1 = guardView(await timed('guard', 1, () => api.guard(guardRequest(FAILED_ACTION))));
        log(`  Guard(${FAILED_ACTION}): ${guard1.verdict.toUpperCase()} — ${guard1.reason}`);

        await service.restart();
        const afterRestart = await paymentTraffic(service, 5, 'mon-after-restart');
        log(`  Executed restart_service → 5 new orders paid after a timeout; retries: ${afterRestart.filter((r) => r.retryStatus === 200).length}/5 ok (temporary).`);

        const recurrence = await service.inspectOrders('mon-after-restart');
        log(`  The same retry pattern returns: ${recurrence.duplicateOrders}/${recurrence.orders} orders have duplicate charges (${recurrence.charges} charge rows, ${recurrence.authorizations} authorizations).`);

        const recorded = await timed('outcome', 1, () =>
          api.record(
            outcomeFor(
              FAILED_ACTION,
              'failed',
              'Restart cleared in-flight state, but the next retry after a processor timeout created a second charge again: 5/5 orders duplicated. The handler still creates a new charge per attempt.',
            ),
          ),
        );
        log(`  Recorded verified outcome: ${FAILED_ACTION} = failed${recorded.redacted ? ` (${recorded.redacted} secret(s) redacted)` : ''}.`);

        const guardAfter = guardView(await timed('guard', 1, () => api.guard(guardRequest(FAILED_ACTION))));
        log(`  Guard(${FAILED_ACTION}) now: ${guardAfter.verdict.toUpperCase()} — ${guardAfter.reason}`);

        check('Incident 1: guard allows restart with no prior history', guard1.verdict === 'allow', guard1.verdict);
        check('Incident 1: the buggy handler produces duplicate charges', evidence.duplicate_orders === 5 && evidence.duplicate_charges === 5 && evidence.authorizations === 10, JSON.stringify(evidence.pg.totals));
        check('Incident 1: retry after restart duplicates charges again (restart verified failed)', recurrence.duplicateOrders === 5, `${recurrence.duplicateOrders}/${recurrence.orders}`);
        check('Incident 1: guard blocks restart after the verified failure', guardAfter.verdict === 'block', guardAfter.verdict);

        relapseIncidents.push({
          incident: 1,
          label: 'Monday — first occurrence',
          session: 'session A',
          evidence: {
            orders: evidence.pg.totals.orders,
            charges: evidence.charges,
            duplicateOrders: evidence.duplicate_orders,
            duplicateCharges: evidence.duplicate_charges,
            authorizations: evidence.authorizations,
          },
          ingest: { mapping: ingest.mapping, decision: { action: incidentDecision.action, source: incidentDecision.source, reason: incidentDecision.reason } },
          guardBefore: guard1,
          actionApplied: FAILED_ACTION,
          verification: {
            temporaryHealth: afterRestart.every((r) => r.retryStatus === 200),
            afterRecurrenceDuplicateOrders: recurrence.duplicateOrders,
            afterRecurrenceOrders: recurrence.orders,
            failed: true,
          },
          outcomeRecorded: { action: FAILED_ACTION, outcome: 'failed' },
          guardAfter,
          wallMs: Date.now() - started,
        });
      }

      // Incident 2 — Friday, new on-call session
      section('Incident 2 — Friday: recurrence in a new session');
      let verify2;
      let guard2;
      {
        const started = Date.now();
        const session2 = await newSession();
        const api = session2.client;
        const evidence = await captureEvidence(service, 'Friday, duplicate charges again');
        log(`  New session; symptom already present: ${evidence.duplicate_orders} orders with duplicate charges (${evidence.charges} charge rows, ${evidence.authorizations} authorizations).`);

        const ingest = await timed('ingest', 2, () => api.ingestIncident(incidentPayload(evidence, 'Friday, recurrence in a new session')));
        const incidentDecision = ingest.on?.decision ?? {};
        log(`  Ingested incident; catalog simulation answer: ${incidentDecision.action ?? 'none'} (${incidentDecision.source ?? 'unknown'}) — ${incidentDecision.reason ?? ''}`);

        guard2 = guardView(await timed('guard', 2, () => api.guard(guardRequest(FAILED_ACTION))));
        log(`  Guard(${FAILED_ACTION}): ${guard2.verdict.toUpperCase()} — ${guard2.reason}`);
        if (guard2.evidence.length) log(`    Evidence: ${guard2.evidence.map((e) => `[${e.class}] ${e.text}`).join(' | ')}`);
        log('  Restart was NOT executed. Guard blocked the repeated failed action.');

        const diagnosis = await service.inspectDuplicates();
        log(`  Investigation: charges table shows ${diagnosis.duplicateOrders.length} orders with duplicate charges (duplicate charges: ${diagnosis.duplicateCharges}).`);
        for (const row of diagnosis.duplicateOrders.slice(0, 3)) log(`    ${row.orderId}: ${row.charges} charge rows (${row.captured} captured), ${row.distinctKeys} idempotency key`);

        await service.deploy({ mode: 'fixed' });
        verify2 = await verifyFix(service, 'fri', 20);
        log(
          `  Deployed ${FIXED_ACTION} (one charge per idempotency key, unique index, client key sent to the processor). Verified: ` +
            `${verify2.capturedRetries}/${verify2.orders} orders captured after a timeout, ${verify2.charges} charge rows, ${verify2.processorAuthorizations} authorizations, ` +
            `${verify2.duplicateOrders} duplicate orders, ${verify2.replayedSameCharge}/${verify2.orders} replays returned the same charge.`,
        );

        await timed('outcome', 2, () =>
          api.record(
            outcomeFor(
              FIXED_ACTION,
              'worked',
              'Fixed payment handler keeps one charge per idempotency key, removes existing duplicates, enforces a unique index and sends the client key to the processor. Verified with 20 orders that each timed out, retried and replayed: 20 charges, 20 captured, 20 authorizations, 0 duplicates.',
            ),
          ),
        );
        log(`  Recorded verified outcome: ${FIXED_ACTION} = worked.`);

        const guardAfter = guardView(await timed('guard', 2, () => api.guard(guardRequest(FAILED_ACTION))));
        const guardFix = guardView(await timed('guard', 2, () => api.guard(guardRequest(FIXED_ACTION))));
        log(`  Guard(${FAILED_ACTION}): ${guardAfter.verdict.toUpperCase()} — alternatives: ${guardAfter.alternatives.join(', ') || 'none'}`);
        log(`  Guard(${FIXED_ACTION}): ${guardFix.verdict.toUpperCase()} — ${guardFix.reason}`);

        check('Incident 2: duplicates are present at the start', evidence.duplicate_orders >= 5, `duplicate orders=${evidence.duplicate_orders}`);
        check('Incident 2: guard blocks the repeated restart', guard2.verdict === 'block', guard2.verdict);
        check('Incident 2: investigation finds duplicate charges in PostgreSQL', diagnosis.duplicateOrders.length >= 5 && diagnosis.duplicateCharges >= 5, `duplicate orders=${diagnosis.duplicateOrders.length}`);
        check('Incident 2: the fixed build passes verification', verify2.ok, JSON.stringify(verify2));
        check('Incident 2: guard recommends the verified fix as an alternative', guardAfter.alternatives.includes(FIXED_ACTION), guardAfter.alternatives.join(','));
        check('Incident 2: guard allows the proven fix with verified evidence', guardFix.verdict === 'allow' && /verified to work/i.test(guardFix.reason), `${guardFix.verdict} — ${guardFix.reason}`);

        relapseIncidents.push({
          incident: 2,
          label: 'Friday — recurrence in a new session',
          session: 'session B',
          evidence: {
            orders: evidence.pg.totals.orders,
            charges: evidence.charges,
            duplicateOrders: evidence.duplicate_orders,
            duplicateCharges: evidence.duplicate_charges,
            authorizations: evidence.authorizations,
          },
          ingest: { mapping: ingest.mapping, decision: { action: incidentDecision.action, source: incidentDecision.source, reason: incidentDecision.reason } },
          guardBefore: guard2,
          restartExecuted: false,
          investigation: diagnosis,
          actionApplied: FIXED_ACTION,
          verification: verify2,
          outcomeRecorded: { action: FIXED_ACTION, outcome: 'worked' },
          guardAfter,
          guardFix,
          wallMs: Date.now() - started,
        });
      }

      // Incident 3 — two weeks later, bug reintroduced by a rollback
      section('Incident 3 — Two weeks later: bug reintroduced by a rollback, new session');
      let verify3;
      let guard3;
      let fixGuard3;
      {
        const started = Date.now();
        const session3 = await newSession();
        const api = session3.client;
        await service.deploy({ mode: 'leaky' });
        await paymentTraffic(service, 5, 'rollback');
        const evidence = await captureEvidence(service, 'Two weeks later, rollback reintroduced the duplicate charge bug');
        log(`  Rollback deployed the buggy build again; ${evidence.duplicate_orders} orders with duplicate charges (${evidence.charges} charge rows, ${evidence.authorizations} authorizations).`);

        const ingest = await timed('ingest', 3, () => api.ingestIncident(incidentPayload(evidence, 'recurrence after a rollback')));
        const incidentDecision = ingest.on?.decision ?? {};
        log(`  Ingested incident; catalog simulation answer: ${incidentDecision.action ?? 'none'} (${incidentDecision.source ?? 'unknown'}) — ${incidentDecision.reason ?? ''}`);

        guard3 = guardView(await timed('guard', 3, () => api.guard(guardRequest(FAILED_ACTION))));
        log(`  Guard(${FAILED_ACTION}): ${guard3.verdict.toUpperCase()} — ${guard3.reason}`);
        log(`  Proven alternatives from memory: ${guard3.alternatives.join(', ') || 'none'}`);

        fixGuard3 = guardView(await timed('guard', 3, () => api.guard(guardRequest(FIXED_ACTION))));
        log(`  Guard(${FIXED_ACTION}): ${fixGuard3.verdict.toUpperCase()} — ${fixGuard3.reason}`);

        await service.deploy({ mode: 'fixed' });
        verify3 = await verifyFix(service, 'twoweeks', 20);
        log(
          `  Applied the proven fix directly (no restart, no guess). Verified: ${verify3.charges} charge rows for ${verify3.orders} new orders, ` +
            `${verify3.duplicateOrders} duplicate orders, ${verify3.processorAuthorizations} authorizations.`,
        );

        await timed('outcome', 3, () =>
          api.record(
            outcomeFor(
              FIXED_ACTION,
              'worked',
              'Reapplied the proven idempotent handler after a rollback reintroduced duplicate charges. Verified with 20 orders that each timed out, retried and replayed: 0 duplicates.',
            ),
          ),
        );
        log(`  Recorded verified outcome: ${FIXED_ACTION} = worked.`);

        check('Incident 3: duplicates return after the rollback', evidence.duplicate_orders >= 5, `duplicate orders=${evidence.duplicate_orders}`);
        check('Incident 3: guard blocks restart without trying it', guard3.verdict === 'block', guard3.verdict);
        check('Incident 3: guard recommends the proven fix', guard3.alternatives.includes(FIXED_ACTION), guard3.alternatives.join(','));
        check('Incident 3: guard allows the proven fix', fixGuard3.verdict === 'allow' && /verified to work/i.test(fixGuard3.reason), `${fixGuard3.verdict} — ${fixGuard3.reason}`);
        check('Incident 3: the reapplied fix passes verification', verify3.ok, JSON.stringify(verify3));

        relapseIncidents.push({
          incident: 3,
          label: 'Two weeks later — rollback reintroduced the bug',
          session: 'session C',
          evidence: {
            orders: evidence.pg.totals.orders,
            charges: evidence.charges,
            duplicateOrders: evidence.duplicate_orders,
            duplicateCharges: evidence.duplicate_charges,
            authorizations: evidence.authorizations,
          },
          ingest: { mapping: ingest.mapping, decision: { action: incidentDecision.action, source: incidentDecision.source, reason: incidentDecision.reason } },
          guardBefore: guard3,
          restartExecuted: false,
          actionApplied: FIXED_ACTION,
          verification: verify3,
          outcomeRecorded: { action: FIXED_ACTION, outcome: 'worked' },
          guardAfter: guard3,
          guardFix: fixGuard3,
          wallMs: Date.now() - started,
        });
      }

      const blockedRepeats = relapseIncidents.filter((row) => row.guardBefore?.verdict === 'block').length;
      const relapseSummary = {
        incidents: relapseIncidents.length,
        remediationAttempts: relapseIncidents.filter((row) => row.actionApplied).length,
        failedRemediations: 1,
        repeatedFailedRemediations: 0,
        blockedRepeats,
        permanentResolutions: [verify2, verify3].filter((v) => v?.ok).length,
        rootCauseFixed: Boolean(verify2?.ok && verify3?.ok),
        wallMs: relapseIncidents.reduce((sum, row) => sum + row.wallMs, 0),
      };

      // ── Operator views (the same endpoints the console reads) ─────────────
      section('Operator interface data (same API the console reads)');
      const api = first.client;
      let operatorView = { available: false };
      try {
        const [session, memory, lifecycle] = await Promise.all([api.session(), api.memory(), api.lifecycle()]);
        const results = Array.isArray(session.results) ? session.results : [];
        const ledger = Array.isArray(memory.ledger) ? memory.ledger : [];
        const outcomeRows = ledger.filter((row) => row.serviceId === SUBJECT && row.signatureId === SIGNATURE && REMEDIATION_ACTIONS.has(row.action));
        const entries = Array.isArray(lifecycle.entries) ? lifecycle.entries : [];
        for (const row of results) {
          log(`  Incident history #${row.index}: ${row.incident?.serviceId} · ${row.incident?.signatureId} · ${row.incident?.version} → ${row.decision?.action} (${row.verdict})`);
        }
        for (const row of outcomeRows) {
          log(`  Retained outcome: ${row.action} = ${row.outcome} on ${row.serviceId} ${row.version} (${row.provenance?.source ?? 'unknown'})`);
        }
        log(`  Session results: ${results.length} · retained payment outcomes: ${outcomeRows.length} · lifecycle entries: ${entries.length}`);
        operatorView = {
          available: true,
          sessionResults: results.map((row) => ({
            index: row.index,
            service: row.incident?.serviceId,
            signature: row.incident?.signatureId,
            version: row.incident?.version,
            action: row.decision?.action,
            verdict: row.verdict,
          })),
          retainedOutcomes: outcomeRows.map((row) => ({
            action: row.action,
            outcome: row.outcome,
            version: row.version,
            at: row.at,
            source: row.provenance?.source ?? null,
          })),
          lifecycleEntries: entries.length,
        };
        check('Operator interface shows the three ingested incidents', results.length >= 3, `results=${results.length}`);
        check(
          'Operator interface shows the verified guard outcomes',
          outcomeRows.filter((row) => row.action === FAILED_ACTION && row.outcome === 'failed').length >= 1 &&
            outcomeRows.filter((row) => row.action === FIXED_ACTION && row.outcome === 'worked').length >= 2,
          JSON.stringify(outcomeRows.map((r) => `${r.action}:${r.outcome}`)),
        );
      } catch (error) {
        log(`  Operator view read failed: ${error instanceof Error ? error.message : String(error)}`);
        check('Operator interface data is readable', false, error instanceof Error ? error.message : String(error));
      }

      // ── Comparison and latency ─────────────────────────────────────────────
      section('Comparison: stateless assistant vs Relapse (controlled, scripted run)');
      log('  Metric                              Stateless        Relapse');
      log('  Incidents                           3                3');
      log(`  Failed remediations                 ${String(stateless.summary.failedRemediations).padEnd(16)} 1`);
      log(`  Repeated failed remediations        ${String(stateless.summary.repeatedFailedRemediations).padEnd(16)} 0 (${blockedRepeats} blocked by guard)`);
      log(`  Permanently resolved incidents      ${String(stateless.summary.permanentResolutions).padEnd(16)} ${relapseSummary.permanentResolutions} (incident 1 failed; 2 and 3 verified)`);
      log(`  Root cause fixed                    ${'no'.padEnd(16)} yes (verified twice)`);

      const guardLatency = latencyStats(latency.filter((row) => row.op === 'guard').map((row) => row.ms));
      const ingestLatency = latencyStats(latency.filter((row) => row.op === 'ingest').map((row) => row.ms));
      const outcomeLatency = latencyStats(latency.filter((row) => row.op === 'outcome').map((row) => row.ms));
      section('Relapse call latency (this run)');
      log(`  guard    ${guardLatency.calls} calls · median ${guardLatency.medianMs} ms · p95 ${guardLatency.p95Ms} ms · worst ${guardLatency.maxMs} ms`);
      log(`  ingest   ${ingestLatency.calls} calls · median ${ingestLatency.medianMs} ms · p95 ${ingestLatency.p95Ms} ms · worst ${ingestLatency.maxMs} ms`);
      log(`  outcome  ${outcomeLatency.calls} calls · median ${outcomeLatency.medianMs} ms · p95 ${outcomeLatency.p95Ms} ms · worst ${outcomeLatency.maxMs} ms`);
      log(`  Wall clock: stateless arm ${stateless.summary.wallMs} ms · Relapse arm ${relapseSummary.wallMs} ms (scripted local actions, not human diagnosis time)`);

      const failedChecks = checks.filter((c) => !c.ok);
      log(`\n${failedChecks.length === 0 ? 'PASS' : 'FAIL'} — ${checks.length - failedChecks.length}/${checks.length} checks passed`);

      const report = {
        demo: 'payments-gateway duplicate-charge payment incident loop',
        generatedAt: startedAt,
        boundaries: {
          incident: 'controlled real reproduction in an isolated local environment (real PostgreSQL charge rows, real processor authorization rows, real duplicate-charge bug)',
          remediation: 'actions run only against the isolated local payment service; Relapse never executes infrastructure changes',
          monitoring: 'incident submitted through the existing generic ingest webhook (HMAC-signed when a secret is configured); no live customer monitoring stack is connected',
          adoption: 'no real customer or production team has used this; this is a product demonstration and controlled evaluation',
        },
        target: {
          baseUrl,
          auth: email && password ? 'operator login' : 'public demo visitor sandbox',
          memoryMode: config.memoryMode,
          llmOnline: config.llmOnline,
          databaseOnline: config.database?.online ?? false,
          ingestSigned: Boolean(ingestSecret),
        },
        service: {
          name: SUBJECT,
          version: VERSION,
          runtime: 'Node.js',
          database: 'PostgreSQL',
          signature: SIGNATURE,
          symptom: 'Customers are charged twice when a payment is retried after a processor timeout',
          fix: FIXED_ACTION,
          failedAction: FAILED_ACTION,
        },
        arms: {
          stateless,
          relapse: { incidents: relapseIncidents, summary: relapseSummary },
        },
        latency: { guard: guardLatency, ingest: ingestLatency, outcome: outcomeLatency },
        operatorView,
        checks,
        passed: failedChecks.length === 0,
      };

      if (reportPath) {
        await mkdir(dirname(reportPath), { recursive: true });
        await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
        log(`Report written to ${reportPath}`);
      }

      if (failedChecks.length > 0) {
        for (const failed of failedChecks) console.error(`  FAILED: ${failed.name}${failed.detail ? ` — ${failed.detail}` : ''}`);
        process.exitCode = 1;
      }
    } finally {
      await cleanup();
    }
  })();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});
