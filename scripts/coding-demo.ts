#!/usr/bin/env node
/**
 * The coding-agent demo — stateless vs guarded, on real test runs.
 *
 *   npm run demo:coding                      # heuristic proposer, offline memory
 *   LLM_API_KEY=... npm run demo:coding      # model-proposed patches, live tokens
 *
 * Every attempt copies a fixture project to a temp directory, applies one
 * candidate patch and runs the project's own `node --test` command. The
 * pass/fail is the exit code, nothing else. The run is written to
 * `docs/experiments/coding-agent-<date>.json` (which the console replays) and
 * `...-<date>.md` (the human report), so the numbers in the docs come from a
 * command that actually ran, with the backend labelled.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Relapse } from '../server/src/agent.js';
import { config } from '../server/src/config.js';
import { defaultProposer, loadRepos, recordingPath, renderCodingMarkdown, runCodingDemo } from '../server/src/coding.js';
import { Ledger } from '../server/src/ledger.js';
import { getMemory, memoryMode } from '../server/src/memory.js';

function main(): Promise<void> {
  return (async () => {
    const repos = loadRepos();
    const backend = memoryMode();
    const proposerLabel = config.llmOnline ? config.llm.model : 'offline heuristic (no model key)';

    console.log('\nRelapse — coding-agent demo');
    console.log(`backend: ${backend}  ·  proposer: ${proposerLabel}  ·  ${repos.length} fixtures\n`);

    const agent = new Relapse({ bank: `relapse-coding-${Date.now().toString(36)}`, memory: getMemory(), ledger: new Ledger() });

    const demo = await runCodingDemo({
      agent,
      repos,
      proposer: defaultProposer(),
      onEvent: (event) => {
        if (event.type === 'mode') console.log(`\n${event.label}`);
        if (event.type === 'episode') {
          const solved = event.episode.green ? 'solved' : 'gave up';
          const extra = [event.episode.blockedByMemory ? `${event.episode.blockedByMemory} blocked` : '', event.episode.staleSkipped ? `${event.episode.staleSkipped} stale` : '']
            .filter(Boolean)
            .join(', ');
          console.log(`  ${event.episode.repo.padEnd(16)} ${event.episode.version}  episode ${event.episode.episode}  ${String(event.episode.attempts).padStart(2)} attempts, ${event.episode.testRuns} test run(s), ${solved}${extra ? ` (${extra})` : ''}`);
        }
      },
    });

    const [naive, guard] = demo.runs;
    const path = recordingPath();
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(demo, null, 2)}\n`);
    const mdPath = path.replace(/\.json$/, '.md');
    writeFileSync(mdPath, renderCodingMarkdown(demo));

    const row = (label: string, run: (typeof demo.runs)[number]): string =>
      `  ${label.padEnd(22)} attempts ${String(run.totals.attempts).padStart(3)}   test runs ${String(run.totals.testRuns).padStart(3)}   repeated ${String(run.totals.repeatedFailedPatches).padStart(2)}   obsolete ${run.totals.obsoleteFixApplied}   blocked ${run.totals.blockedByMemory}   stale ${run.totals.staleSkipped}   solved ${run.totals.green}/${run.totals.episodes}`;
    console.log('');
    if (naive) console.log(row('stateless (no memory)', naive));
    if (guard) console.log(row('guarded (Relapse)', guard));

    console.log(`\nwrote ${mdPath}`);
    console.log(`wrote ${path}\n`);
  })();
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});
