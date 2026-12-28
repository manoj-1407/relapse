import { describe, expect, it } from 'vitest';
import { datasetOutcomes, datasetScenario, datasetSummary, loadDataset, validateDataset } from '../src/dataset.js';
import { allScenarios, scenarioById } from '../src/scenarios.js';
import { SERVICE_BY_ID, SIGNATURE_BY_ID, VERSIONS, allowedActions, truthFor } from '../src/catalog.js';

describe('incident corpus (P1-4)', () => {
  it('loads, validates and stays within the catalog', () => {
    const dataset = loadDataset();
    expect(dataset.incidents.length).toBeGreaterThanOrEqual(30);
    expect(dataset.provenance.toLowerCase()).toContain('synthetic');

    for (const incident of dataset.incidents) {
      const service = SERVICE_BY_ID.get(incident.serviceId);
      expect(service, `${incident.id} service`).toBeDefined();
      expect(service?.signatures).toContain(incident.signatureId);
      expect(VERSIONS).toContain(incident.version);
      expect(incident.logs.length).toBeGreaterThan(0);
      expect(incident.attemptedFixes.length).toBeGreaterThan(0);
    }
  });

  it('keeps worked/failed fixes consistent with the simulator ground truth', () => {
    for (const incident of loadDataset().incidents) {
      const truth = truthFor(incident.signatureId, incident.version);
      const allowed = allowedActions(incident.signatureId);
      for (const fix of incident.attemptedFixes) {
        expect(allowed, `${incident.id} action allowed`).toContain(fix.action);
        if (fix.outcome === 'worked') expect(truth, `${incident.id} ${fix.action} works`).toContain(fix.action);
        else expect(truth, `${incident.id} ${fix.action} fails`).not.toContain(fix.action);
      }
      expect(incident.attemptedFixes.some((fix) => fix.outcome === 'worked')).toBe(true);
    }
  });

  it('covers a spread of signatures and services', () => {
    const summary = datasetSummary();
    expect(summary.signatures).toBeGreaterThanOrEqual(8);
    expect(summary.services).toBeGreaterThanOrEqual(5);
    expect(summary.failed).toBeGreaterThan(0);
    expect(summary.worked).toBeGreaterThan(0);
  });

  it('rejects a corpus that contradicts the simulator', () => {
    const dataset = loadDataset();
    const clone = structuredClone(dataset);
    const broken = clone.incidents.find((incident) => incident.signatureId === 'db-pool-exhaustion' && incident.version === 'v1');
    if (!broken) throw new Error('fixture missing');
    // Mark a fix as working when the simulator says it fails on v1.
    broken.attemptedFixes = [{ action: 'restart_pods', outcome: 'worked' }];
    expect(() => validateDataset(clone)).toThrow(/simulator/i);
  });

  it('flattens into verified outcome rows', () => {
    const rows = datasetOutcomes();
    expect(rows.length).toBeGreaterThanOrEqual(60);
    for (const row of rows) {
      expect(row.kind).toBe('outcome');
      expect(SIGNATURE_BY_ID.has(row.signatureId ?? '')).toBe(true);
      expect(['worked', 'failed']).toContain(row.outcome);
    }
  });

  it('is reachable as a runnable scenario', () => {
    const scenario = datasetScenario();
    expect(scenario.timeline.length).toBeGreaterThanOrEqual(30);
    expect(allScenarios().map((entry) => entry.id)).toContain('field-notes');
    expect(scenarioById('field-notes')?.name).toBe(scenario.name);
  });
});
