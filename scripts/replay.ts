#!/usr/bin/env node
/**
 * Counterfactual replay — run an incident history through Agent Guard.
 *
 *   npm run replay                         # the bundled sample dataset
 *   npm run replay -- --file export.csv    # your own export (CSV or JSON)
 *   npm run replay -- --minutes 25 --cost 120
 *
 * Deterministic and offline: no model is consulted and no keys are needed, so a
 * clean clone prints the same report. The run is written to
 * `docs/experiments/replay-<date>.md`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OfflineMemory } from '../server/src/memory.js';
import { parseIncidentExport, replayIncidents, renderReplayMarkdown } from '../server/src/replay.js';
import type { ReplayAssumptions } from '../server/src/replay.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const experimentsDir = join(root, 'docs', 'experiments');
const SAMPLE = join(root, 'examples', 'replay', 'sample-incidents.csv');

function usage(): void {
  console.log('Relapse — counterfactual replay\n');
  console.log('  npm run replay [-- options]\n');
  console.log('  --file <path>     a CSV or JSON incident export. Default: the bundled sample.');
  console.log('  --minutes <n>     engineering minutes per attempt. Default: 15.');
  console.log('  --cost <n>        blended engineer cost per hour. Default: 90.');
  console.log('  --no-write        print the summary but do not write the report file.');
  console.log('  --help            this message.');
}

function numberArg(args: string[], i: number, flag: string): number {
  const value = Number(args[i + 1]);
  if (!Number.isFinite(value) || value < 0) throw new Error(`${flag} needs a non-negative number`);
  return value;
}

function printSummary(report: Awaited<ReturnType<typeof replayIncidents>>, label: string): void {
  const t = report.totals;
  const pct = (part: number, whole: number): string => (whole === 0 ? '—' : `${((part / whole) * 100).toFixed(1)}%`);
  console.log(`\n  source: ${label}   window: ${report.from.slice(0, 10)} → ${report.to.slice(0, 10)}   incidents: ${report.records}\n`);
  console.log(`  ${'attempts'.padEnd(12)} ${String(t.attempts).padStart(6)}`);
  console.log(`  ${'failures'.padEnd(12)} ${String(t.failures).padStart(6)}`);
  console.log(`  ${'repeats'.padEnd(12)} ${String(t.repeats).padStart(6)}   (baseline repeated failed attempts)`);
  console.log(`  ${'prevented'.padEnd(12)} ${String(t.prevented).padStart(6)}   (failures the guard would have stopped)`);
  console.log(`  ${'false alarm'.padEnd(12)} ${String(t.falseAlarm).padStart(6)}   (working fixes the guard would also stop)`);
  console.log(`  ${'new failures'.padEnd(12)} ${String(t.newFailures).padStart(6)}   (not preventable)`);
  console.log(`  ${'precision'.padEnd(12)} ${pct(t.prevented, t.wouldBlock).padStart(6)}   (prevented ÷ blocked)\n`);
  console.log(`  estimated savings: ${report.savings.engineerHours.toFixed(1)} engineer-hours ` +
    `(${report.assumptions.currency} ${report.savings.cost.toLocaleString('en-US', { maximumFractionDigits: 0 })} at ` +
    `${report.assumptions.minutesPerAttempt} min/attempt, ${report.assumptions.hourlyCost}/hour)\n`);
}

function main(): Promise<void> {
  return (async () => {
    const args = process.argv.slice(2);
    let file = SAMPLE;
    let write = true;
    const assumptions: Partial<ReplayAssumptions> = {};

    for (let i = 0; i < args.length; i += 1) {
      const arg = args[i];
      if (arg === '--file') {
        const value = args[i + 1];
        if (!value || value.startsWith('--')) throw new Error('--file needs a path');
        file = resolve(process.cwd(), value);
        i += 1;
      } else if (arg === '--minutes') {
        assumptions.minutesPerAttempt = numberArg(args, i, '--minutes');
        i += 1;
      } else if (arg === '--cost') {
        assumptions.hourlyCost = numberArg(args, i, '--cost');
        i += 1;
      } else if (arg === '--no-write') {
        write = false;
      } else if (arg === '--help' || arg === '-h') {
        usage();
        return;
      } else {
        throw new Error(`unknown argument "${arg}" (try --help)`);
      }
    }

    const text = readFileSync(file, 'utf8');
    const source = file === SAMPLE ? 'sample' : 'upload';
    const input = file.endsWith('.json') ? { rows: JSON.parse(text) as unknown } : { csv: text };

    const parsed = parseIncidentExport(input);
    if (parsed.records.length === 0) {
      throw new Error(`no usable rows in ${basename(file)}${parsed.errors.length ? `:\n  ${parsed.errors.slice(0, 5).join('\n  ')}` : ''}`);
    }
    if (parsed.errors.length) console.warn(`  ${parsed.errors.length} row(s) skipped:\n  ${parsed.errors.slice(0, 5).join('\n  ')}`);

    const report = await replayIncidents({ records: parsed.records, memory: new OfflineMemory(), assumptions, source });
    console.log('\nRelapse — counterfactual replay');
    printSummary(report, source === 'sample' ? 'bundled sample dataset' : basename(file));

    if (write) {
      const date = report.generatedAt.slice(0, 10);
      const path = join(experimentsDir, `replay-${date}.md`);
      mkdirSync(experimentsDir, { recursive: true });
      writeFileSync(path, renderReplayMarkdown(report));
      console.log(`  wrote ${path}\n`);
    }
  })();
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});
