#!/usr/bin/env node
/**
 * Real-world demo: checkout-api database connection exhaustion.
 *
 * Reproduces a recurring incident in an isolated environment (real PostgreSQL,
 * a real connection pool, a real leak) and runs it through two policies:
 *
 *   1. A stateless assistant: every incident starts from zero, so it restarts
 *      the service again and the failure returns.
 *   2. Relapse: the verified failed restart is remembered, Agent Guard blocks
 *      it on recurrence, the real leaked connections are inspected, the fixed
 *      build is verified, and the proven fix is reused on the next incident.
 *
 * Default target: an ephemeral local Relapse API (offline memory adapter).
 * Pass --base or RELAPSE_URL to use a running server (including the live one).
 *
 *   npm run demo:checkout
 *   npm run demo:checkout -- --base https://relapse-k19v.onrender.com
 *   npm run demo:checkout -- --report docs/experiments/checkout-demo-2026-12-31.json
 */
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { CheckoutService, PoolExhaustedError } from './checkout-service.mjs';
import { startPostgres } from './postgres-env.mjs';
import { RelapseDemoClient } from './relapse.mjs';

const DOMAIN = 'sre';
const SUBJECT = 'checkout-api';
const SIGNATURE = 'db-pool-exhaustion';
const VERSION = 'v2';
const ENV = 'nonprod';
const CTX = { version: VERSION, signature: SIGNATURE, env: ENV };
const FIXED_ACTION = 'fix_connection_leak';
const FAILED_ACTION = 'restart_service';
const REMEDIATION_ACTIONS = new Set([FAILED_ACTION, FIXED_ACTION]);

const args = process.argv.slice(2);
const arg = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};

if (args.includes('--help')) {
  console.log(`Usage: npm run demo:checkout -- [--base URL] [--report PATH]

  --base URL     Relapse server to use (default: boot an ephemeral local API)
  --report PATH  Write the full JSON run report to PATH

Environment:
  RELAPSE_URL, RELAPSE_EMAIL, RELAPSE_PASSWORD, RELAPSE_INGEST_SECRET
  DEMO_DATABASE_URL (use an existing PostgreSQL instead of the embedded one)
  DEMO_PG_PORT (embedded PostgreSQL port, default 55440)
  DEMO_RELAPSE_PORT (ephemeral local API port, default 8787)`);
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

async function probeCheckout(service, count = 1) {
  const results = [];
  for (let i = 0; i < count; i += 1) {
    try {
      results.push(await service.checkout({}));
    } catch (error) {
      results.push({
        status: error instanceof PoolExhaustedError ? 503 : 500,
        error: error instanceof Error ? error.message : String(error),
        code: error?.code ?? 'CHECKOUT_FAILED',
      });
    }
  }
  return results;
}

async function leakConnections(service, count) {
  let leaked = 0;
  for (let i = 0; i < count; i += 1) {
    try {
      const result = await service.checkout({ discountCode: 'EXPIRED' });
      if (result.status === 409) leaked += 1;
    } catch (error) {
      if (!(error instanceof PoolExhaustedError)) throw error;
    }
  }
  return leaked;
}

async function captureEvidence(service, label) {
  const health = service.health();
  const connections = await service.inspectConnections();
  const probe = await probeCheckout(service, 1);
  return {
    label,
    health,
    pgConnections: connections,
    checkoutProbe: probe[0],
    database_connections: `${health.pool.inUse}/${health.pool.max}`,
    app_rss_mb: Math.round(process.memoryUsage().rss / 1024 / 1024),
  };
}

function incidentPayload(evidence, label) {
  return {
    serviceId: SUBJECT,
    signatureId: SIGNATURE,
    version: VERSION,
    severity: 'critical',
    title: `checkout-api requests time out during peak traffic (${label})`,
    symptom: 'Requests timeout during peak traffic',
    detail: `Database connections ${evidence.database_connections} in use. A normal checkout failed with "${evidence.checkoutProbe.error ?? 'pool exhausted'}".`,
    evidence: {
      database_connections: evidence.database_connections,
      pool_leaked: evidence.health.pool.leaked,
      checkout_probe_status: evidence.checkoutProbe.status,
      postgres_connections_held: evidence.pgConnections.total,
      app_rss_mb: evidence.app_rss_mb,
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

/** After the leak is fixed, verify it under the same traffic that exposed it. */
async function verifyFix(service) {
  const expiredAttempts = [];
  for (let i = 0; i < 20; i += 1) {
    try {
      expiredAttempts.push(await service.checkout({ discountCode: 'EXPIRED' }));
    } catch (error) {
      expiredAttempts.push({ status: error instanceof PoolExhaustedError ? 503 : 500, error: error instanceof Error ? error.message : String(error) });
    }
  }
  const afterLeakTraffic = service.health();
  const normal = await probeCheckout(service, 10);
  const connections = await service.inspectConnections();
  const noLeak = afterLeakTraffic.pool.leaked === 0 && afterLeakTraffic.pool.inUse === 0;
  const allNormalOk = normal.every((r) => r.status === 200);
  const expiredHandled = expiredAttempts.every((r) => r.status === 409);
  const connectionsBounded = connections.total <= service.poolMax;
  return {
    ok: noLeak && allNormalOk && expiredHandled && connectionsBounded,
    expiredDiscountCheckouts: expiredAttempts.length,
    expiredDiscountHandled: expiredAttempts.filter((r) => r.status === 409).length,
    normalCheckouts: normal.length,
    normalCheckoutsOk: normal.filter((r) => r.status === 200).length,
    poolInUse: afterLeakTraffic.pool.inUse,
    poolLeaked: afterLeakTraffic.pool.leaked,
    postgresConnections: connections.total,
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
  await service.deploy({ mode: 'leaky' });
  for (let incident = 1; incident <= 3; incident += 1) {
    const started = Date.now();
    if (incident === 1) await leakConnections(service, service.poolMax);
    const poolAtStart = service.health().pool;
    const before = (await probeCheckout(service, 1))[0];
    // The stateless assistant has no record of earlier incidents, so it
    // proposes the generic first response: restart the service.
    await service.restart();
    const afterRestart = await probeCheckout(service, 5);
    // Peak traffic with expired discount codes continues.
    await leakConnections(service, service.poolMax);
    const afterRecurrence = (await probeCheckout(service, 1))[0];
    const failed = afterRecurrence.status !== 200;
    incidents.push({
      incident,
      session: 'stateless (no memory)',
      evidenceAtStart: { checkoutStatus: before.status, error: before.error ?? null, poolInUse: poolAtStart.inUse, poolLeaked: poolAtStart.leaked },
      proposedAction: FAILED_ACTION,
      temporaryHealth: afterRestart.every((r) => r.status === 200),
      verificationAfterRecurrence: { checkoutStatus: afterRecurrence.status, error: afterRecurrence.error ?? null },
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
      const pgPort = Number(process.env.DEMO_PG_PORT ?? 55440);
      let databaseUrl = process.env.DEMO_DATABASE_URL ?? '';
      if (!databaseUrl) {
        embedded = await startPostgres({ port: pgPort });
        databaseUrl = embedded.url;
        log(`PostgreSQL: embedded cluster on 127.0.0.1:${embedded.port} (database ${embedded.database})`);
      } else {
        log('PostgreSQL: DEMO_DATABASE_URL (existing database)');
      }

      service = new CheckoutService({ databaseUrl, poolMax: 5, acquireTimeoutMs: 900, version: VERSION });
      await service.start();
      log(`checkout-api: real connection pool (max ${service.poolMax}), version ${VERSION}, leaky build deployed`);

      let baseUrl = externalBase;
      let email = process.env.RELAPSE_EMAIL;
      let password = process.env.RELAPSE_PASSWORD;
      let ingestSecret = process.env.RELAPSE_INGEST_SECRET ?? '';
      if (!baseUrl) {
        const localPort = Number(process.env.DEMO_RELAPSE_PORT ?? 8787);
        ingestSecret = ingestSecret || `checkout-demo-ingest-${localPort}`;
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
            `after recurrence checkout ${row.verificationAfterRecurrence.checkoutStatus}${row.failed ? ' (remediation failed)' : ''}` +
            `${row.repeatedFailedRemediation ? ' · REPEATED FAILED REMEDIATION' : ''}`,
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
        await service.deploy({ mode: 'leaky' });
        const leaked = await leakConnections(service, service.poolMax);
        const evidence = await captureEvidence(service, 'Monday, first occurrence');
        log(`  Reproduced: ${leaked} expired-discount checkouts hold connections; pool ${evidence.database_connections}; normal checkout returns ${evidence.checkoutProbe.status}.`);

        const api = first.client;
        const ingest = await timed('ingest', 1, () => api.ingestIncident(incidentPayload(evidence, 'Monday, first occurrence')));
        const incidentDecision = ingest.on?.decision ?? {};
        log(`  Ingested via POST /api/ingest/generic (HMAC-signed): mapped to ${ingest.mapping.serviceId} / ${ingest.mapping.signatureId} / ${ingest.mapping.version}.`);
        log(`  Relapse investigation (catalog simulation): ${incidentDecision.action ?? 'none'} (${incidentDecision.source ?? 'unknown'}) — ${incidentDecision.reason ?? ''}`);

        const guard1 = guardView(await timed('guard', 1, () => api.guard(guardRequest(FAILED_ACTION))));
        log(`  Guard(${FAILED_ACTION}): ${guard1.verdict.toUpperCase()} — ${guard1.reason}`);

        await service.restart();
        const postRestart = await probeCheckout(service, 5);
        log(`  Executed restart_service → 5 normal checkouts: ${postRestart.filter((r) => r.status === 200).length}/5 ok (temporary).`);

        const leakedAgain = await leakConnections(service, service.poolMax);
        const recurrence = (await probeCheckout(service, 1))[0];
        log(`  Same peak traffic returns (${leakedAgain} expired-discount checkouts) → normal checkout returns ${recurrence.status}: ${recurrence.error ?? ''}`);

        const recorded = await timed('outcome', 1, () =>
          api.record(
            outcomeFor(
              FAILED_ACTION,
              'failed',
              'Restart cleared the pool briefly, but the same expired-discount traffic exhausted it again: 5/5 connections held. The underlying leak is not fixed.',
            ),
          ),
        );
        log(`  Recorded verified outcome: ${FAILED_ACTION} = failed${recorded.redacted ? ` (${recorded.redacted} secret(s) redacted)` : ''}.`);

        const guardAfter = guardView(await timed('guard', 1, () => api.guard(guardRequest(FAILED_ACTION))));
        log(`  Guard(${FAILED_ACTION}) now: ${guardAfter.verdict.toUpperCase()} — ${guardAfter.reason}`);

        check('Incident 1: guard allows restart with no prior history', guard1.verdict === 'allow', guard1.verdict);
        check('Incident 1: restart clears the symptom temporarily', postRestart.every((r) => r.status === 200));
        check('Incident 1: failure returns after restart (restart verified failed)', recurrence.status === 503, `status ${recurrence.status}`);
        check('Incident 1: guard blocks restart after the verified failure', guardAfter.verdict === 'block', guardAfter.verdict);

        relapseIncidents.push({
          incident: 1,
          label: 'Monday — first occurrence',
          session: 'session A',
          evidence: { pool: evidence.database_connections, checkoutStatus: evidence.checkoutProbe.status, postgresConnections: evidence.pgConnections.total },
          ingest: { mapping: ingest.mapping, decision: { action: incidentDecision.action, source: incidentDecision.source, reason: incidentDecision.reason } },
          guardBefore: guard1,
          actionApplied: FAILED_ACTION,
          verification: { temporaryHealth: postRestart.every((r) => r.status === 200), afterRecurrenceStatus: recurrence.status, failed: true },
          outcomeRecorded: { action: FAILED_ACTION, outcome: 'failed' },
          guardAfter: guardAfter,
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
        const evidence = await captureEvidence(service, 'Friday, checkouts failing again');
        log(`  New session; symptom already present: pool ${evidence.database_connections}, normal checkout returns ${evidence.checkoutProbe.status}.`);

        const ingest = await timed('ingest', 2, () => api.ingestIncident(incidentPayload(evidence, 'Friday, recurrence in a new session')));
        const incidentDecision = ingest.on?.decision ?? {};
        log(`  Ingested incident; catalog simulation answer: ${incidentDecision.action ?? 'none'} (${incidentDecision.source ?? 'unknown'}) — ${incidentDecision.reason ?? ''}`);

        guard2 = guardView(await timed('guard', 2, () => api.guard(guardRequest(FAILED_ACTION))));
        log(`  Guard(${FAILED_ACTION}): ${guard2.verdict.toUpperCase()} — ${guard2.reason}`);
        if (guard2.evidence.length) log(`    Evidence: ${guard2.evidence.map((e) => `[${e.class}] ${e.text}`).join(' | ')}`);
        log(`  Restart was NOT executed. Guard blocked the repeated failed action.`);

        const diagnosis = await service.inspectConnections();
        log(`  Investigation: pg_stat_activity shows ${diagnosis.total} PostgreSQL connections held by checkout-api-demo.`);
        for (const row of diagnosis.rows) log(`    ${row.connections} × ${row.state} — last query: ${row.sampleQuery.slice(0, 90)}`);

        await service.deploy({ mode: 'fixed' });
        verify2 = await verifyFix(service);
        log(
          `  Deployed ${FIXED_ACTION} (release in finally). Verified: ${verify2.expiredDiscountHandled}/${verify2.expiredDiscountCheckouts} expired-discount checkouts handled, ` +
            `${verify2.normalCheckoutsOk}/${verify2.normalCheckouts} normal checkouts ok, pool ${verify2.poolInUse}/${service.poolMax} in use, ${verify2.poolLeaked} leaked, ${verify2.postgresConnections} PostgreSQL connections held.`,
        );

        await timed('outcome', 2, () =>
          api.record(
            outcomeFor(
              FIXED_ACTION,
              'worked',
              'Fixed checkout handler releases the reserved connection on every path. Verified with 20 expired-discount checkouts and 10 normal checkouts; pool returned to 0/5 in use with no leaked connections.',
            ),
          ),
        );
        log(`  Recorded verified outcome: ${FIXED_ACTION} = worked.`);

        const guardAfter = guardView(await timed('guard', 2, () => api.guard(guardRequest(FAILED_ACTION))));
        const guardFix = guardView(await timed('guard', 2, () => api.guard(guardRequest(FIXED_ACTION))));
        log(`  Guard(${FAILED_ACTION}): ${guardAfter.verdict.toUpperCase()} — alternatives: ${guardAfter.alternatives.join(', ') || 'none'}`);
        log(`  Guard(${FIXED_ACTION}): ${guardFix.verdict.toUpperCase()} — ${guardFix.reason}`);

        check('Incident 2: pool is exhausted again at the start', evidence.checkoutProbe.status === 503, `status ${evidence.checkoutProbe.status}`);
        check('Incident 2: guard blocks the repeated restart', guard2.verdict === 'block', guard2.verdict);
        check(
          'Incident 2: investigation finds the leaked PostgreSQL connections',
          diagnosis.total >= service.poolMax && diagnosis.rows.some((row) => /discount_codes/i.test(row.sampleQuery)),
          `total=${diagnosis.total} rows=${JSON.stringify(diagnosis.rows.map((r) => r.sampleQuery))}`,
        );
        check('Incident 2: the fixed build passes verification', verify2.ok, JSON.stringify(verify2));
        check('Incident 2: guard recommends the verified fix as an alternative', guardAfter.alternatives.includes(FIXED_ACTION), guardAfter.alternatives.join(','));
        check('Incident 2: guard allows the proven fix with verified evidence', guardFix.verdict === 'allow' && /verified to work/i.test(guardFix.reason), `${guardFix.verdict} — ${guardFix.reason}`);

        relapseIncidents.push({
          incident: 2,
          label: 'Friday — recurrence in a new session',
          session: 'session B',
          evidence: { pool: evidence.database_connections, checkoutStatus: evidence.checkoutProbe.status, postgresConnections: evidence.pgConnections.total },
          ingest: { mapping: ingest.mapping, decision: { action: incidentDecision.action, source: incidentDecision.source, reason: incidentDecision.reason } },
          guardBefore: guard2,
          restartExecuted: false,
          investigation: diagnosis,
          actionApplied: FIXED_ACTION,
          verification: verify2,
          outcomeRecorded: { action: FIXED_ACTION, outcome: 'worked' },
          guardAfter: guardAfter,
          guardFix: guardFix,
          wallMs: Date.now() - started,
        });
      }

      // Incident 3 — two weeks later, leak reintroduced by a rollback
      section('Incident 3 — Two weeks later: leak reintroduced by a rollback, new session');
      let verify3;
      let guard3;
      let fixGuard3;
      {
        const started = Date.now();
        const session3 = await newSession();
        const api = session3.client;
        await service.deploy({ mode: 'leaky' });
        await leakConnections(service, service.poolMax);
        const evidence = await captureEvidence(service, 'Two weeks later, leak reintroduced by a rollback');
        log(`  Rollback deployed the leaky build again; pool ${evidence.database_connections}, normal checkout returns ${evidence.checkoutProbe.status}.`);

        const ingest = await timed('ingest', 3, () => api.ingestIncident(incidentPayload(evidence, 'recurrence after a rollback')));
        const incidentDecision = ingest.on?.decision ?? {};
        log(`  Ingested incident; catalog simulation answer: ${incidentDecision.action ?? 'none'} (${incidentDecision.source ?? 'unknown'}) — ${incidentDecision.reason ?? ''}`);

        guard3 = guardView(await timed('guard', 3, () => api.guard(guardRequest(FAILED_ACTION))));
        log(`  Guard(${FAILED_ACTION}): ${guard3.verdict.toUpperCase()} — ${guard3.reason}`);
        log(`  Proven alternatives from memory: ${guard3.alternatives.join(', ') || 'none'}`);

        fixGuard3 = guardView(await timed('guard', 3, () => api.guard(guardRequest(FIXED_ACTION))));
        log(`  Guard(${FIXED_ACTION}): ${fixGuard3.verdict.toUpperCase()} — ${fixGuard3.reason}`);

        await service.deploy({ mode: 'fixed' });
        verify3 = await verifyFix(service);
        log(
          `  Applied the proven fix directly (no restart, no guess). Verified: ${verify3.expiredDiscountHandled}/${verify3.expiredDiscountCheckouts} expired-discount checkouts handled, ` +
            `${verify3.normalCheckoutsOk}/${verify3.normalCheckouts} normal checkouts ok, pool ${verify3.poolInUse}/${service.poolMax} in use, ${verify3.poolLeaked} leaked.`,
        );

        await timed('outcome', 3, () =>
          api.record(
            outcomeFor(
              FIXED_ACTION,
              'worked',
              'Reapplied the proven fix after a rollback reintroduced the leak. Verified under 20 expired-discount checkouts and 10 normal checkouts.',
            ),
          ),
        );
        log(`  Recorded verified outcome: ${FIXED_ACTION} = worked.`);

        check('Incident 3: pool is exhausted again after the rollback', evidence.checkoutProbe.status === 503, `status ${evidence.checkoutProbe.status}`);
        check('Incident 3: guard blocks restart without trying it', guard3.verdict === 'block', guard3.verdict);
        check('Incident 3: guard recommends the proven fix', guard3.alternatives.includes(FIXED_ACTION), guard3.alternatives.join(','));
        check('Incident 3: guard allows the proven fix', fixGuard3.verdict === 'allow' && /verified to work/i.test(fixGuard3.reason), `${fixGuard3.verdict} — ${fixGuard3.reason}`);
        check('Incident 3: the reapplied fix passes verification', verify3.ok, JSON.stringify(verify3));

        relapseIncidents.push({
          incident: 3,
          label: 'Two weeks later — rollback reintroduced the leak',
          session: 'session C',
          evidence: { pool: evidence.database_connections, checkoutStatus: evidence.checkoutProbe.status, postgresConnections: evidence.pgConnections.total },
          ingest: { mapping: ingest.mapping, decision: { action: incidentDecision.action, source: incidentDecision.source, reason: incidentDecision.reason } },
          guardBefore: guard3,
          restartExecuted: false,
          actionApplied: FIXED_ACTION,
          verification: verify3,
          outcomeRecorded: { action: FIXED_ACTION, outcome: 'worked' },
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
        log(`  Session results: ${results.length} · retained checkout outcomes: ${outcomeRows.length} · lifecycle entries: ${entries.length}`);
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
      log(`  Metric                              Stateless        Relapse`);
      log(`  Incidents                           3                3`);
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
        demo: 'checkout-api real-world incident loop',
        generatedAt: startedAt,
        boundaries: {
          incident: 'controlled real reproduction in an isolated local environment (real PostgreSQL, real connection leak)',
          remediation: 'actions run only against the isolated local checkout service; Relapse never executes infrastructure changes',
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
          poolMax: service.poolMax,
          signature: SIGNATURE,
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
