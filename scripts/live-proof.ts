#!/usr/bin/env node
/**
 * Live Hindsight proof — does the deployment actually run on Hindsight?
 *
 *   npm run proof                 # refuses unless a live key is configured
 *   HINDSIGHT_API_KEY=... npm run proof
 *
 * This refuses to run against the offline mirror on purpose: the whole point is
 * to show that retain -> recall -> reflect -> directives -> mental models ->
 * consolidated observations all work against the real Hindsight API, with
 * latency, so a claimed "live" deployment is backed by evidence rather than a
 * screenshot. It writes into an isolated, timestamped bank and never touches the
 * operator's real evidence.
 *
 * Steps that touch the live API print PASS/FAIL with latency; any failure exits
 * non-zero. `getVersion().features` is printed verbatim so we never guess which
 * capabilities the deployment actually exposes.
 */
import { getMemory, memoryMode } from '../server/src/memory.js'
import { runProof } from '../server/src/proof.js'

async function main(): Promise<void> {
  const mode = memoryMode()
  if (mode === 'offline') {
    console.error(
      '\nnpm run proof refused.\n' +
        'memoryMode() is "offline" — the process is using the deterministic mirror, not Hindsight.\n' +
        'Set HINDSIGHT_API_KEY (and LLM_API_KEY for reflect) and rerun. Do not present offline output as Hindsight.\n',
    )
    process.exitCode = 2
    return
  }

  const bank = `relapse-proof-${Date.now().toString(36)}`
  console.log(`\nRelapse — live Hindsight proof`)
  console.log(`backend: ${mode}  ·  bank: ${bank}\n`)

  const report = await runProof(getMemory(), bank)

  for (const entry of report.steps) {
    const mark = entry.ok ? 'PASS' : 'FAIL'
    console.log(`${mark}  ${entry.name.padEnd(38)} ${String(entry.latencyMs).padStart(6)}ms  ${entry.detail}`)
  }

  console.log(`\n${report.failed === 0 ? 'PASS' : 'FAIL'} — ${report.passed}/${report.steps.length} steps passed on ${report.backend}`)
  if (report.failed > 0) process.exitCode = 1
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error))
  process.exitCode = 1
})
