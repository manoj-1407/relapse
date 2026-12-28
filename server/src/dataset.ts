import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SERVICE_BY_ID, SIGNATURE_BY_ID, VERSIONS, allowedActions, truthFor } from './catalog.js';
import type { RecalledMemory } from './types.js';
import type { ScenarioDef } from './scenarios.js';

/**
 * The synthetic incident corpus that backs the Incident lab picker and the
 * `npm run seed` command. It is data, not code: realistic symptoms, logs and
 * worked/failed fixes for a spread of services and versions.
 *
 * Honesty rules baked in here:
 *  - every incident is labelled synthetic in the file's `provenance` field;
 *  - each incident must reference a real service, a real signature on that
 *    service, a real version, and only actions the catalog allows for that
 *    signature;
 *  - a fix marked `worked` must match the simulator's ground truth (`TRUTH`),
 *    and a fix marked `failed` must not — so the dataset never contradicts the
 *    engine it feeds. `validateDataset()` enforces all of this and throws.
 */
export interface DatasetFix {
  action: string;
  outcome: 'worked' | 'failed';
  note?: string;
}

export interface DatasetIncident {
  id: string;
  title: string;
  serviceId: string;
  signatureId: string;
  version: string;
  severity: 'sev1' | 'sev2' | 'sev3';
  symptom: string;
  logs: string[];
  attemptedFixes: DatasetFix[];
  rootCause: string;
}

export interface IncidentDataset {
  dataset: string;
  version: string;
  generatedAt: string;
  provenance: string;
  incidents: DatasetIncident[];
}

const DATASET_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'data', 'incidents', 'incidents.json');

let cached: IncidentDataset | null = null;

/** Load, validate and cache the corpus. Throws (loudly) on any inconsistency. */
export function loadDataset(): IncidentDataset {
  if (cached) return cached;
  const raw = JSON.parse(readFileSync(DATASET_PATH, 'utf8')) as IncidentDataset;
  validateDataset(raw);
  cached = raw;
  return raw;
}

export function validateDataset(dataset: IncidentDataset): void {
  if (!dataset || !Array.isArray(dataset.incidents)) throw new Error('incident dataset: missing incidents array');
  if (dataset.incidents.length < 30) throw new Error(`incident dataset: expected 30+ incidents, found ${dataset.incidents.length}`);
  if (!dataset.provenance || !/synthetic/i.test(dataset.provenance)) throw new Error('incident dataset: provenance must be labelled synthetic');

  const seen = new Set<string>();
  for (const incident of dataset.incidents) {
    const where = `incident ${incident.id}`;
    if (!incident.id || seen.has(incident.id)) throw new Error(`${where}: duplicate or missing id`);
    seen.add(incident.id);

    const service = SERVICE_BY_ID.get(incident.serviceId);
    if (!service) throw new Error(`${where}: unknown service '${incident.serviceId}'`);
    const signature = SIGNATURE_BY_ID.get(incident.signatureId);
    if (!signature) throw new Error(`${where}: unknown signature '${incident.signatureId}'`);
    if (!service.signatures.includes(incident.signatureId)) throw new Error(`${where}: ${service.id} does not have signature '${incident.signatureId}'`);
    if (!VERSIONS.includes(incident.version as (typeof VERSIONS)[number])) throw new Error(`${where}: unknown version '${incident.version}'`);
    if (!['sev1', 'sev2', 'sev3'].includes(incident.severity)) throw new Error(`${where}: invalid severity '${incident.severity}'`);
    if (!incident.symptom?.trim()) throw new Error(`${where}: missing symptom`);
    if (!incident.rootCause?.trim()) throw new Error(`${where}: missing root cause`);
    if (!Array.isArray(incident.logs) || incident.logs.length === 0) throw new Error(`${where}: needs at least one log line`);
    if (!Array.isArray(incident.attemptedFixes) || incident.attemptedFixes.length === 0) throw new Error(`${where}: needs at least one attempted fix`);

    const allowed = allowedActions(incident.signatureId);
    const truth = truthFor(incident.signatureId, incident.version);
    for (const fix of incident.attemptedFixes) {
      if (!allowed.includes(fix.action)) throw new Error(`${where}: action '${fix.action}' is not allowed for '${incident.signatureId}'`);
      if (fix.outcome !== 'worked' && fix.outcome !== 'failed') throw new Error(`${where}: fix outcome must be worked or failed`);
      const survives = truth.includes(fix.action);
      if (fix.outcome === 'worked' && !survives) throw new Error(`${where}: '${fix.action}' is marked worked but the simulator does not treat it as a fix on ${incident.version}`);
      if (fix.outcome === 'failed' && survives) throw new Error(`${where}: '${fix.action}' is marked failed but the simulator treats it as a fix on ${incident.version}`);
    }
    if (!incident.attemptedFixes.some((fix) => fix.outcome === 'worked')) throw new Error(`${where}: no working fix recorded (the corpus must show what resolved it)`);
  }
}

export interface DatasetSummary {
  incidents: number;
  services: number;
  signatures: number;
  versions: string[];
  worked: number;
  failed: number;
  bySignature: { signatureId: string; title: string; count: number }[];
}

export function datasetSummary(dataset: IncidentDataset = loadDataset()): DatasetSummary {
  const signatures = new Set<string>();
  const services = new Set<string>();
  let worked = 0;
  let failed = 0;
  const perSignature = new Map<string, number>();
  for (const incident of dataset.incidents) {
    signatures.add(incident.signatureId);
    services.add(incident.serviceId);
    perSignature.set(incident.signatureId, (perSignature.get(incident.signatureId) ?? 0) + 1);
    for (const fix of incident.attemptedFixes) fix.outcome === 'worked' ? (worked += 1) : (failed += 1);
  }
  return {
    incidents: dataset.incidents.length,
    services: services.size,
    signatures: signatures.size,
    versions: [...new Set(dataset.incidents.map((incident) => incident.version))].sort(),
    worked,
    failed,
    bySignature: [...perSignature.entries()]
      .map(([signatureId, count]) => ({ signatureId, title: SIGNATURE_BY_ID.get(signatureId)?.title ?? signatureId, count }))
      .sort((a, b) => b.count - a.count),
  };
}

/** Flatten the corpus into the same verified outcome rows the memory layer stores. */
export function datasetOutcomes(dataset: IncidentDataset = loadDataset()): RecalledMemory[] {
  const rows: RecalledMemory[] = [];
  for (const incident of dataset.incidents) {
    for (const fix of incident.attemptedFixes) {
      rows.push({
        text: `On ${incident.serviceId} ${incident.version}, for '${incident.signatureId}', the action ${fix.action} ${fix.outcome}.`,
        kind: 'outcome',
        serviceId: incident.serviceId,
        signatureId: incident.signatureId,
        version: incident.version,
        action: fix.action,
        outcome: fix.outcome,
      });
    }
  }
  return rows;
}

/** A scenario built directly from the corpus, so the Incident lab can replay it. */
export function datasetScenario(dataset: IncidentDataset = loadDataset()): ScenarioDef {
  return {
    id: 'field-notes',
    name: 'Field notes (37 incidents)',
    tagline: 'A synthetic corpus of real-shaped incidents, replayed through one memory.',
    story:
      `A synthetic corpus of ${dataset.incidents.length} incidents across pool exhaustion, OOM kills, cache stampedes, ` +
      'cert expiry, hot shards, retry storms, consumer lag, thread deadlock, DNS flapping and disk pressure. Each incident ' +
      'carries realistic logs and the fixes that failed and worked, so the memory can be seeded and replayed exactly as an ' +
      'on-call week would be. Source patterns are documented SRE failure classes; every record is synthetic.',
    timeline: dataset.incidents.map((incident) => ({
      serviceId: incident.serviceId,
      signatureId: incident.signatureId,
      version: incident.version,
    })),
  };
}
