import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Saved real-world experiment reports. Each report is captured from an actual
 * run of the runnable examples (checkout-api, payments-gateway) and includes
 * its boundaries, measured results and checks. The console shows these as a
 * recorded walkthrough: it replays saved evidence and makes no live calls.
 */
export interface RecordedExperiment {
  file: string;
  [key: string]: unknown;
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const experimentsDir = join(repoRoot, 'docs', 'experiments');

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Load the newest saved demo report for a prefix (`checkout` or `payment`).
 * Reports are named `<prefix>-demo-<date>[-local|-live].json`. For the newest
 * date, a live run is preferred over a local run.
 */
export function loadExperiment(prefix: string, dir: string = experimentsDir): RecordedExperiment | null {
  if (!existsSync(dir)) return null;
  const pattern = new RegExp(`^${escapeRegExp(prefix)}-demo-(\\d{4}-\\d{2}-\\d{2})(?:-[a-z0-9]+)?\\.json$`);
  const candidates = readdirSync(dir)
    .map((name) => ({ name, match: pattern.exec(name) }))
    .filter((entry): entry is { name: string; match: RegExpExecArray } => entry.match !== null);
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    const byDate = b.match[1]!.localeCompare(a.match[1]!);
    if (byDate !== 0) return byDate;
    const aLive = a.name.includes('-live') ? 1 : 0;
    const bLive = b.name.includes('-live') ? 1 : 0;
    return bLive - aLive || a.name.localeCompare(b.name);
  });
  const chosen = candidates[0]!;
  try {
    const parsed = JSON.parse(readFileSync(join(dir, chosen.name), 'utf8')) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if (!parsed.arms || typeof parsed.arms !== 'object') return null;
    if (!Array.isArray(parsed.checks)) return null;
    return { ...parsed, file: basename(chosen.name) };
  } catch {
    return null;
  }
}
