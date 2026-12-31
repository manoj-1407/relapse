import { createHmac, timingSafeEqual } from 'node:crypto';

import { SERVICE_BY_ID, SIGNATURES, SIGNATURE_BY_ID, VERSIONS } from './catalog.js';
import type { Service, SignatureDef } from './types.js';

/**
 * Alert ingestion: turn the payloads real systems actually send (Alertmanager
 * webhooks, PagerDuty events, or our own generic template) into a Relapse
 * incident — a service, a failure signature and a running version — so an
 * incoming alert can drive a decision without a human re-typing the incident.
 *
 * The mapping is deliberately explainable: every field that was inferred rather
 * than supplied is reported back in `inferred`, and anything unmappable is a
 * 422, never a silently wrong incident.
 */
export type IngestSource = 'alertmanager' | 'pagerduty' | 'generic';

export interface IngestMapping {
  source: IngestSource;
  serviceId: string;
  signatureId: string;
  version: string;
  /** The customer-facing symptom text carried into the decision trace. */
  symptom: string;
  /** A short human title for the alert, when the payload carried one. */
  title: string;
  /** Normalised severity: sev1 | sev2 | sev3. */
  severity: 'sev1' | 'sev2' | 'sev3';
  /** Field paths that were inferred rather than supplied by the payload. */
  inferred: string[];
}

export type IngestResult = { value: IngestMapping } | { error: string };

const SEVERITY: Record<string, 'sev1' | 'sev2' | 'sev3'> = {
  critical: 'sev1', fatal: 'sev1', page: 'sev1', p1: 'sev1', high: 'sev1',
  warning: 'sev2', major: 'sev2', error: 'sev2', p2: 'sev2',
  info: 'sev3', minor: 'sev3', low: 'sev3', p3: 'sev3', p4: 'sev3',
};

/** Keyword → signature inference, ordered so the most specific patterns win. */
const SIGNATURE_HINTS: { id: string; re: RegExp }[] = [
  { id: 'db-pool-exhaustion', re: /(remaining connection slots|connection pool|pool exhaust|could not obtain|too many connections|acquiring database connection)/i },
  { id: 'oom-kill', re: /(oomkill|out of memory|exit code 137|killed process|memory limit reached|resident memory)/i },
  { id: 'cert-expiry', re: /(certificate has expired|x509|tls handshake|cert(ificate)? expir)/i },
  { id: 'disk-pressure', re: /(no space left|enospc|disk pressure|disk usage|volume full)/i },
  { id: 'connection-leak', re: /(too many open files|file descriptor|accept queue|fd leak)/i },
  { id: 'cache-stampede', re: /(stampede|thundering herd|cache hit ratio|origin 5xx)/i },
  { id: 'retry-storm', re: /(retry storm|circuit breaker|thundering|retries overwhelm)/i },
  { id: 'queue-backlog', re: /(consumer lag|queue depth|backlog|dead.?letter|dlq)/i },
  { id: 'hot-partition', re: /(hot shard|hot partition|shard skew|skewed)/i },
  { id: 'thread-deadlock', re: /(deadlock)/i },
  { id: 'dns-flap', re: /(servfail|dns flap|name resolution|resolving upstream|dns)/i },
  { id: 'duplicate-charge', re: /(duplicate charge|charged twice|double.?charg|same idempotency key)/i },
];

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

/** Flatten a nested value into a searchable string (bounded, to stay cheap). */
function flatten(value: unknown, budget = 4000): string {
  const parts: string[] = [];
  const walk = (node: unknown) => {
    if (parts.join(' ').length > budget) return;
    if (typeof node === 'string') parts.push(node);
    else if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === 'object') for (const item of Object.values(node)) walk(item);
  };
  walk(value);
  return parts.join(' ');
}

function severityOf(raw: string): 'sev1' | 'sev2' | 'sev3' {
  return SEVERITY[raw.trim().toLowerCase()] ?? 'sev2';
}

/** Map any version-looking string onto the catalog's v1..v3 window. */
function normalizeVersion(raw: string): { version: string; inferred: boolean } {
  const value = raw.trim().toLowerCase();
  if ((VERSIONS as readonly string[]).includes(value)) return { version: value, inferred: false };
  const match = value.match(/v?(\d+)/);
  if (match) {
    const n = Math.min(Math.max(Number(match[1]), 1), VERSIONS.length);
    return { version: `v${n}`, inferred: true };
  }
  return { version: 'v1', inferred: true };
}

/** Infer a failure signature from free text, by keyword then by literal id. */
export function inferSignature(text: string): string | null {
  const lowered = text.toLowerCase();
  for (const sig of SIGNATURES) if (lowered.includes(sig.id)) return sig.id;
  for (const hint of SIGNATURE_HINTS) if (hint.re.test(text)) return hint.id;
  return null;
}

/** Pick a service consistent with the signature, preferring a supplied hint. */
function resolveService(hint: string, signatureId: string): { serviceId: string; inferred: boolean } | null {
  const compatible: Service[] = [];
  for (const service of SERVICE_BY_ID.values()) {
    if (service.signatures.includes(signatureId)) compatible.push(service);
  }
  if (compatible.length === 0) return null;
  const clean = hint.trim().toLowerCase();
  if (clean) {
    const exact = compatible.find((service) => service.id === clean);
    if (exact) return { serviceId: exact.id, inferred: false };
    const partial = compatible.find((service) => clean.includes(service.id) || service.id.includes(clean));
    if (partial) return { serviceId: partial.id, inferred: false };
  }
  const fallback = compatible[0];
  return fallback ? { serviceId: fallback.id, inferred: true } : null;
}

function signatureDef(signatureId: string): SignatureDef | undefined {
  return SIGNATURE_BY_ID.get(signatureId);
}

/** Build the final mapping, filling symptom/severity and recording inferences. */
function assemble(
  source: IngestSource,
  input: { serviceHint: string; signatureHint: string; versionHint: string; text: string; title: string; severity: string },
): IngestResult {
  const inferred: string[] = [];

  const signatureId = SIGNATURE_BY_ID.has(input.signatureHint)
    ? input.signatureHint
    : inferSignature(`${input.signatureHint} ${input.text}`);
  if (!signatureId) return { error: 'could not map the alert to a known failure signature; include a signature id or a recognisable error pattern' };
  if (!SIGNATURE_BY_ID.has(input.signatureHint) && signatureId) inferred.push('signatureId');

  const resolved = resolveService(input.serviceHint, signatureId);
  if (!resolved) return { error: `no catalog service handles signature '${signatureId}'` };
  if (resolved.inferred) inferred.push('serviceId');

  const { version, inferred: versionInferred } = normalizeVersion(input.versionHint);
  if (versionInferred) inferred.push('version');

  const def = signatureDef(signatureId);
  const symptom = input.text.trim() ? input.text.trim().slice(0, 400) : def?.symptom ?? 'alert';
  const title = input.title.trim() || def?.title || signatureId;

  return {
    value: {
      source,
      serviceId: resolved.serviceId,
      signatureId,
      version,
      symptom,
      title,
      severity: severityOf(input.severity || def?.severity || ''),
      inferred,
    },
  };
}

/** Alertmanager webhook (v4): `{ alerts: [{ labels, annotations }] }`. */
export function mapAlertmanager(raw: unknown): IngestResult {
  const payload = asRecord(raw);
  const alerts = Array.isArray(payload.alerts) ? payload.alerts : [];
  if (alerts.length === 0) return { error: 'alertmanager payload has no alerts' };
  const alert = asRecord(alerts[0]);
  const labels = asRecord(alert.labels);
  const annotations = asRecord(alert.annotations);

  const serviceHint = asString(labels.service) || asString(labels.app) || asString(labels.job) || asString(labels.deployment);
  const signatureHint = asString(labels.alertname) || asString(labels.alert);
  const versionHint = asString(labels.version) || asString(labels.release);
  const text = [
    asString(annotations.summary),
    asString(annotations.description),
    asString(annotations.message),
    flatten(labels),
  ].filter(Boolean).join(' \n ');
  const title = asString(annotations.summary) || asString(labels.alertname);

  return assemble('alertmanager', { serviceHint, signatureHint, versionHint, text, title, severity: asString(labels.severity) });
}

/** PagerDuty: accepts the classic `payload` shape and the v3 `messages[].event.data` shape. */
export function mapPagerduty(raw: unknown): IngestResult {
  const payload = asRecord(raw);
  const messages = Array.isArray(payload.messages) ? payload.messages : [];
  const message = messages.length ? asRecord(messages[0]) : payload;
  const event = asRecord(message.event) ?? {};
  const data = asRecord(asRecord(event).data) ?? asRecord(message.payload) ?? asRecord(message.data);
  const body = Object.keys(data).length ? data : message;

  const serviceHint = asString(asRecord(body.service).summary) || asString(asRecord(body.service).name) || asString(body.service) || asString(body.group);
  const signatureHint = asString(body.alertname) || asString(body.summary) || asString(body.title);
  const versionHint = asString(body.version) || asString(body.release);
  const text = [asString(body.title), asString(body.summary), asString(body.description), flatten(body.details), flatten(body.custom_details)].filter(Boolean).join(' \n ');
  const title = asString(body.title) || asString(body.summary);
  const severity = asString(body.urgency) || asString(asRecord(body.severity).value) || asString(body.severity);

  return assemble('pagerduty', { serviceHint, signatureHint, versionHint, text, title, severity });
}

/** Our own template: explicit fields, with inference as a fallback. */
export function mapGeneric(raw: unknown): IngestResult {
  const body = asRecord(raw);
  const serviceHint = asString(body.serviceId) || asString(body.service);
  const signatureHint = asString(body.signatureId) || asString(body.signature);
  const versionHint = asString(body.version);
  const text = [asString(body.symptom), asString(body.detail), asString(body.description), asString(body.title)].filter(Boolean).join(' \n ');
  const title = asString(body.title) || asString(body.symptom);
  return assemble('generic', { serviceHint, signatureHint, versionHint, text, title, severity: asString(body.severity) });
}

const MAPPERS: Record<IngestSource, (raw: unknown) => IngestResult> = {
  alertmanager: mapAlertmanager,
  pagerduty: mapPagerduty,
  generic: mapGeneric,
};

export function mapIngest(source: IngestSource, raw: unknown): IngestResult {
  return MAPPERS[source](raw);
}

/**
 * Verify the HMAC-SHA256 of the raw request body against the configured secret.
 * Accepts `sha256=<hex>` or a bare `<hex>` and compares in constant time.
 */
export function verifyIngestSignature(secret: string, rawBody: string, header: string | undefined): boolean {
  if (!secret) return false;
  const supplied = (header ?? '').trim().replace(/^sha256=/i, '');
  if (!/^[a-f0-9]{64}$/i.test(supplied)) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(supplied, 'hex');
  } catch {
    return false;
  }
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Sample payloads shipped to docs/samples and served by `GET /api/ingest/samples`. */
export const INGEST_SAMPLES: { source: IngestSource; label: string; body: unknown }[] = [
  {
    source: 'alertmanager',
    label: 'Alertmanager webhook',
    body: {
      version: '4',
      status: 'firing',
      groupKey: '{}:{alertname="CheckoutPoolExhaustion"}',
      alerts: [
        {
          status: 'firing',
          labels: { alertname: 'CheckoutPoolExhaustion', service: 'checkout-api', version: 'v2', severity: 'critical' },
          annotations: {
            summary: 'checkout-api p99 latency above 4s',
            description: 'FATAL: remaining connection slots are reserved for non-replication superuser connections',
          },
          startsAt: '2026-12-27T02:14:00Z',
          fingerprint: 'a1b2c3d4',
        },
      ],
    },
  },
  {
    source: 'pagerduty',
    label: 'PagerDuty event',
    body: {
      event: {
        id: 'evt-9f2',
        event_type: 'incident.triggered',
        data: {
          title: 'auth-service: certificate has expired or is not yet valid',
          urgency: 'high',
          service: { summary: 'auth-service' },
          details: { version: 'v1', error: 'x509: certificate has expired or is not yet valid' },
        },
      },
    },
  },
  {
    source: 'generic',
    label: 'Generic template',
    body: {
      serviceId: 'search-indexer',
      signatureId: 'oom-kill',
      version: 'v3',
      severity: 'critical',
      symptom: 'pods restarting with exit code 137, resident memory climbing to the ceiling',
      title: 'search-indexer OOMKilled',
    },
  },
];
