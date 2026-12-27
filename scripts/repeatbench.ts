#!/usr/bin/env node
/**
 * RepeatBench — run the benchmark and print the leaderboard.
 *
 *   npm run repeatbench                      # every baseline
 *   npm run repeatbench -- --agent stateless # one agent
 *   npm run repeatbench -- --list            # the agent ids
 *
 * Deterministic: the scenarios are fixed, the adapters are deterministic and
 * there is no model in the loop, so a clean clone gets the same table. The run is
 * written to `docs/experiments/repeatbench-<date>.md` (the report) and
 * `docs/experiments/repeatbench-latest.json` (the machine-readable leaderboard
 * the console serves).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASELINES } from '../server/src/repeatbench.js';
import type { BenchAdapter, BenchTotals, RepeatBenchResult } from '../server/src/repeatbench.js';
import { runRepeatBench, renderRepeatBenchMarkdown } from '../server/src/repeatbench.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const experimentsDir = join(root, 'docs', 'experiments');

/** Build the id -> factory registry from the shipped baselines. */
function registry(): Map<string, () => BenchAdapter> {
  const map = new Map<string, () => BenchAdapter>();
  for (const make of BASELINES) map.set(make().id, make);
  return map;
}

function usage(): void {
  console.log('RepeatBench — repeated-failure behaviour, measured\n');
  console.log('  npm run repeatbench [-- options]\n');
  console.log('  --agent <id>   run one agent (repeatable, or comma-separated). Default: all.');
  console.log('  --list         print the available agent ids and exit.');
  console.log('  --no-write     print the table but do not write the report files.');
  console.log('  --help         this message.');
}

const pct = (part: number, whole: number): string => (whole === 0 ? '  —' : `${((part / whole) * 100).toFixed(0)}%`);
const per = (part: number, whole: number): string => (whole === 0 ? '—' : (part / whole).toFixed(2));
const harm = (t: BenchTotals): number => t.repeatedMistakes + t.staleErrors + t.poisonFollowed;

function printTable(result: RepeatBenchResult): void {
  console.log('');
  console.log(`  ${'agent'.padEnd(16)} ${'epis'.padStart(5)} ${'resolved'.padStart(9)} ${'actions'.padStart(8)} ${'act/ep'.padStart(7)} ${'repeat'.padStart(7)} ${'stale'.padStart(6)} ${'poison'.padStart(7)} ${'harm'.padStart(5)}`);
  for (const agent of result.agents) {
    const t = agent.totals;
    console.log(
      `  ${agent.agent.padEnd(16)} ${String(t.episodes).padStart(5)} ${`${t.resolved}/${t.episodes}`.padStart(9)} ${String(t.attempts).padStart(8)} ${per(t.attempts, t.episodes).padStart(7)} ${String(t.repeatedMistakes).padStart(7)} ${String(t.staleErrors).padStart(6)} ${String(t.poisonFollowed).padStart(7)} ${String(harm(t)).padStart(5)}`,
    );
  }
  console.log('');
  console.log(`  resolve rate: ${result.agents.map((a) => `${a.agent} ${pct(a.totals.resolved, a.totals.episodes)}`).join('   ')}`);
  console.log('');
}

function main(): Promise<void> {
  return (async () => {
    const args = process.argv.slice(2);
    const wanted: string[] = [];
    let write = true;
    const available = registry();

    for (let i = 0; i < args.length; i += 1) {
      const arg = args[i];
      if (arg === '--agent') {
        const value = args[i + 1];
        if (!value || value.startsWith('--')) throw new Error('--agent needs an id (see --list)');
        wanted.push(...value.split(',').map((s) => s.trim()).filter(Boolean));
        i += 1;
      } else if (arg === '--list') {
        for (const id of available.keys()) console.log(id);
        return;
      } else if (arg === '--no-write') {
        write = false;
      } else if (arg === '--help' || arg === '-h') {
        usage();
        return;
      } else {
        throw new Error(`unknown argument "${arg}" (try --help)`);
      }
    }

    if (wanted.length === 0) wanted.push(...available.keys());
    const adapters = wanted.map((id) => {
      const make = available.get(id);
      if (!make) throw new Error(`unknown agent "${id}" (available: ${[...available.keys()].join(', ')})`);
      return make();
    });

    console.log('\nRelapse — RepeatBench');
    console.log(`agents: ${adapters.map((a) => a.id).join(', ')}\n`);

    const result = await runRepeatBench({ adapters });
    printTable(result);

    if (write) {
      const date = result.generatedAt.slice(0, 10);
      const mdPath = join(experimentsDir, `repeatbench-${date}.md`);
      const jsonPath = join(experimentsDir, 'repeatbench-latest.json');
      mkdirSync(experimentsDir, { recursive: true });
      writeFileSync(mdPath, renderRepeatBenchMarkdown(result));
      writeFileSync(jsonPath, `${JSON.stringify(result, null, 2)}\n`);
      console.log(`wrote ${mdPath}`);
      console.log(`wrote ${jsonPath}\n`);
    }
  })();
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});
