import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RedTeamReport } from './redteam.js';
import type { ScenarioRun } from './types.js';

/**
 * A recorded Watch Story walkthrough: real responses captured from a live
 * deployment, stored with their capture time and commit, and replayed by the
 * tour when a visitor chooses the recorded mode. Replaying it makes no API
 * calls and is labelled "Recorded" in the UI. It is never presented as a live
 * run, and a failed live request never falls back to it automatically.
 */
export interface TourRecording {
  recorded: true;
  capturedAt: string;
  commit: string;
  model: string;
  memoryMode: string;
  note: string;
  steps: {
    'scenario-migration'?: ScenarioRun;
    'scenario-onboarding'?: ScenarioRun;
    redteam?: RedTeamReport;
    lessons?: { text: string; basedOn: string[]; memoryMode?: string };
    proof?: { mode: 'hindsight' | 'offline'; bank: string; at: string; probe: unknown };
  };
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const tourRecordingsDir = join(repoRoot, 'docs', 'experiments');

/** The newest recorded walkthrough, or null when none has been captured yet. */
export function loadTourRecording(dir: string = tourRecordingsDir): { path: string; recording: TourRecording } | null {
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir)
    .filter((name) => /^tour-recording-\d{4}-\d{2}-\d{2}\.json$/.test(name))
    .sort();
  const newest = files[files.length - 1];
  if (!newest) return null;
  const path = join(dir, newest);
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as TourRecording;
    if (parsed?.recorded !== true || !parsed.steps || typeof parsed.steps !== 'object') return null;
    if (!parsed.capturedAt || !parsed.commit) return null;
    return { path, recording: parsed };
  } catch {
    return null;
  }
}

export function tourRecordingFile(path: string): string {
  return basename(path);
}
