import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Context } from '../src/context.js';
import { buildServer } from '../src/server.js';
import { loadTourRecording } from '../src/tour-recording.js';

/** A valid minimal recorded walkthrough fixture. */
const fixture = (capturedAt: string, commit: string) => ({
  recorded: true,
  capturedAt,
  commit,
  model: 'gemini-test',
  memoryMode: 'hindsight',
  note: 'captured fixture',
  steps: {
    'scenario-migration': {
      id: 'migration',
      name: 'The v2 migration',
      story: 'fixture',
      generatedAt: capturedAt,
      off: { results: [], metrics: {}, series: [] },
      on: { results: [], metrics: {}, series: [] },
    },
  },
});

describe('recorded tour walkthrough', () => {
  let dir = '';
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'relapse-tour-'));
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('returns null when no recording exists', () => {
    expect(loadTourRecording(dir)).toBeNull();
    const empty = mkdtempSync(join(tmpdir(), 'relapse-tour-empty-'));
    try {
      expect(loadTourRecording(empty)).toBeNull();
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });

  it('loads the newest valid recording and ignores malformed files', () => {
    writeFileSync(join(dir, 'tour-recording-2026-01-01.json'), JSON.stringify(fixture('2026-01-01T00:00:00.000Z', 'aaa')));
    writeFileSync(join(dir, 'tour-recording-2026-02-01.json'), JSON.stringify(fixture('2026-02-01T00:00:00.000Z', 'bbb')));
    const found = loadTourRecording(dir);
    expect(found?.recording.commit).toBe('bbb');
    expect(found?.recording.recorded).toBe(true);
    expect(found?.path.endsWith('tour-recording-2026-02-01.json')).toBe(true);
    // A broken newest file fails closed instead of silently serving an older capture.
    writeFileSync(join(dir, 'tour-recording-2026-03-01.json'), '{ not json');
    expect(loadTourRecording(dir)).toBeNull();
  });

  it('refuses a file that is not labelled recorded or lacks capture metadata', () => {
    const bad = mkdtempSync(join(tmpdir(), 'relapse-tour-bad-'));
    try {
      writeFileSync(join(bad, 'tour-recording-2026-04-01.json'), JSON.stringify({ ...fixture('x', 'ccc'), recorded: false }));
      expect(loadTourRecording(bad)).toBeNull();
      writeFileSync(join(bad, 'tour-recording-2026-04-01.json'), JSON.stringify({ ...fixture('x', 'ccc'), capturedAt: '' }));
      expect(loadTourRecording(bad)).toBeNull();
    } finally {
      rmSync(bad, { recursive: true, force: true });
    }
  });

  it('exposes the recording through the public API only when one exists', async () => {
    const app = await buildServer(new Context(), { publicDemo: true });
    try {
      const res = await app.inject({ method: 'GET', url: '/api/tour/recording' });
      const real = loadTourRecording();
      if (real) {
        expect(res.statusCode).toBe(200);
        const body = res.json() as { recorded: boolean; commit: string; capturedAt: string; steps: Record<string, unknown> };
        expect(body.recorded).toBe(true);
        expect(body.commit).toBe(real.recording.commit);
        expect(body.steps['scenario-migration']).toBeDefined();
      } else {
        expect(res.statusCode).toBe(404);
      }
    } finally {
      await app.close();
    }
  });
});
