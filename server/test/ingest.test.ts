import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listActionAdapters, planAction } from '../src/actions/index.js';
import {
  INGEST_SAMPLES,
  inferSignature,
  mapAlertmanager,
  mapGeneric,
  mapPagerduty,
  verifyIngestSignature,
} from '../src/ingest.js';
import { Context } from '../src/context.js';
import { buildServer } from '../src/server.js';

const sample = (source: 'alertmanager' | 'pagerduty' | 'generic'): Record<string, unknown> =>
  (INGEST_SAMPLES.find((entry) => entry.source === source)?.body ?? {}) as Record<string, unknown>;

describe('alert ingestion mapping', () => {
  it('maps an Alertmanager webhook to a catalog incident', () => {
    const result = mapAlertmanager(sample('alertmanager'));
    expect('value' in result).toBe(true);
    if (!('value' in result)) return;
    expect(result.value.serviceId).toBe('checkout-api');
    expect(result.value.signatureId).toBe('db-pool-exhaustion');
    expect(result.value.version).toBe('v2');
    expect(result.value.severity).toBe('sev1');
  });

  it('maps a PagerDuty event and infers the signature from the text', () => {
    const result = mapPagerduty(sample('pagerduty'));
    expect('value' in result).toBe(true);
    if (!('value' in result)) return;
    expect(result.value.source).toBe('pagerduty');
    expect(result.value.signatureId).toBe('cert-expiry');
    expect(result.value.serviceId).toBe('auth-service');
  });

  it('maps the generic template and prefers explicit fields', () => {
    const result = mapGeneric(sample('generic'));
    expect('value' in result).toBe(true);
    if (!('value' in result)) return;
    expect(result.value.serviceId).toBe('search-indexer');
    expect(result.value.signatureId).toBe('oom-kill');
    expect(result.value.version).toBe('v3');
  });

  it('infers a signature from a raw error pattern', () => {
    expect(inferSignature('FATAL: remaining connection slots are reserved')).toBe('db-pool-exhaustion');
    expect(inferSignature('ENOSPC: no space left on device')).toBe('disk-pressure');
    expect(inferSignature('nothing recognisable here')).toBeNull();
  });

  it('refuses a payload it cannot map instead of guessing', () => {
    const result = mapGeneric({ service: 'checkout-api', symptom: 'mysterious wobble' });
    expect('error' in result).toBe(true);
  });

  it('normalises an unknown version onto the catalog window and flags it', () => {
    const result = mapGeneric({ serviceId: 'auth-service', signatureId: 'cert-expiry', version: '1.9.4' });
    expect('value' in result).toBe(true);
    if (!('value' in result)) return;
    expect(result.value.version).toBe('v1');
    expect(result.value.inferred).toContain('version');
  });
});

describe('ingest HMAC verification', () => {
  const secret = 's3cret-shared-key';
  const body = JSON.stringify({ hello: 'world' });
  const good = createHmac('sha256', secret).update(body).digest('hex');

  it('accepts a correct sha256 signature and rejects a wrong one', () => {
    expect(verifyIngestSignature(secret, body, `sha256=${good}`)).toBe(true);
    expect(verifyIngestSignature(secret, body, good)).toBe(true);
    expect(verifyIngestSignature(secret, body, 'sha256=deadbeef')).toBe(false);
    expect(verifyIngestSignature('', body, `sha256=${good}`)).toBe(false);
    expect(verifyIngestSignature(secret, body, undefined)).toBe(false);
  });
});

describe('action adapters', () => {
  it('never marks an adapter as executing, and dry-run prints a command', () => {
    for (const adapter of listActionAdapters()) expect(adapter.simulated).toBe(true);
    const plan = planAction('dryRunKubectl', 'restart_pods', { serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v2', symptom: '' });
    expect(plan.simulated).toBe(true);
    expect(plan.command).toContain('rollout restart');
    const simulated = planAction('simulated', 'restart_pods', { serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v2', symptom: '' });
    expect(simulated.command).toBeNull();
  });
});

describe('POST /api/ingest/:source', () => {
  let app: Awaited<ReturnType<typeof buildServer>>;

  beforeAll(async () => {
    app = await buildServer(new Context(), { publicDemo: true });
  });

  afterAll(async () => {
    await app.close();
  });

  it('turns a sample Alertmanager payload into a decision', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/ingest/alertmanager', payload: sample('alertmanager') });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.mapping.serviceId).toBe('checkout-api');
    expect(body.on.decision).toBeTruthy();
    expect(body.on.decision.action).toBeTruthy();
    expect(body.adapter.simulated).toBe(true);
  });

  it('accepts a dry-run adapter selector', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/ingest/generic?adapter=dryRunKubectl', payload: sample('generic') });
    expect(res.statusCode).toBe(200);
    expect(res.json().adapter.adapter).toBe('dryRunKubectl');
  });

  it('404s an unknown source and 422s an unmappable payload', async () => {
    expect((await app.inject({ method: 'POST', url: '/api/ingest/nope', payload: {} })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: '/api/ingest/alertmanager', payload: { alerts: [] } })).statusCode).toBe(422);
  });

  it('serves the samples for the UI', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/ingest/samples' });
    expect(res.statusCode).toBe(200);
    expect(res.json().samples.length).toBe(3);
  });

  it('records incident history without inventing verified outcomes', async () => {
    const ingest = await app.inject({
      method: 'POST',
      url: '/api/ingest/generic',
      payload: { serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v2', symptom: 'connection pool exhausted' },
    });
    expect(ingest.statusCode).toBe(200);
    const rawCookie = ingest.headers['set-cookie'];
    const cookie = (Array.isArray(rawCookie) ? rawCookie[0] : rawCookie)?.split(';')[0] ?? '';
    const session = await app.inject({ method: 'GET', url: '/api/session', headers: { cookie } });
    expect(session.statusCode).toBe(200);
    expect(session.json().results).toHaveLength(1);
    // The simulator answer for this alert is not evidence: a guard call on the
    // same sandbox must not see a verified failure from the ingest itself.
    const guard = await app.inject({
      method: 'POST',
      url: '/api/guard',
      headers: { cookie },
      payload: { domain: 'sre', subject: 'checkout-api', context: { version: 'v2', signature: 'db-pool-exhaustion', env: 'nonprod' }, proposedAction: 'restart_pods' },
    });
    expect(guard.statusCode).toBe(200);
    expect(guard.json().verdict).toBe('allow');
    expect(guard.json().evidence.filter((entry: { class: string }) => entry.class === 'verified')).toHaveLength(0);
  });
});
