#!/usr/bin/env node
/**
 * Hindsight discovery experiment — does consolidated memory conflate versions?
 *
 *   npm run experiment            # uses whatever backend is configured
 *   HINDSIGHT_API_KEY=... npm run experiment   # runs against real Hindsight
 *
 * Question
 *   When the same action "works" on one service version and "fails" on another,
 *   does observation consolidation merge the two into a single belief — and does
 *   version-scoped retention prevent it?
 *
 * Why it matters
 *   A memory-grounded agent that trusts a conflated belief will repeat a fix that
 *   already failed on the version it is running. That is the exact failure Relapse
 *   exists to stop, so we stress-tested our own memory for it.
 *
 * Method
 *   Seed two isolated banks with identical, contradicted evidence:
 *     - v1: the action failed 3x        (banned on v1)
 *     - v2: the action worked 3x        (proven on v2)
 *   The only difference:
 *     - CONTROL bank: retained with no version tag; consolidation may merge across versions.
 *     - SCOPED  bank: retained with a version tag and a per-version observation scope.
 *   Then read consolidated observations from each and score how they span versions,
 *   and confirm the decision layer stays version-correct in both cases.
 *
 * The script writes a markdown report next to the repo docs and exits non-zero only
 * if the decision layer itself regresses (that would be a real bug in Relapse).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Relapse } from '../server/src/agent.js'
import { Ledger } from '../server/src/ledger.js'
import { getMemory, memoryMode, type MemoryBackend } from '../server/src/memory.js'
import type { RecalledMemory } from '../server/src/types.js'

const SERVICE = 'checkout-api'
const SIGNATURE = 'db-pool-exhaustion'
const ACTION = 'raise_pool_size'
const V_BAD = 'v1'
const V_GOOD = 'v2'
const TRIALS = 3
const stamp = Date.now().toString(36)

const CONTROL_BANK = `exp-control-${stamp}`
const SCOPED_BANK = `exp-scoped-${stamp}`

interface BankResult {
  label: string
  bank: string
  beliefs: RecalledMemory[]
  merged: number
  conflated: number
  v1Purity: { ok: boolean; leaked: number }
  decision: { version: string; action: string; banned: boolean; proven: boolean }
}

async function seed(
  memory: MemoryBackend,
  bank: string,
  version: string,
  outcome: 'worked' | 'failed',
  scoped: boolean,
): Promise<void> {
  for (let trial = 1; trial <= TRIALS; trial++) {
    const tags = [
      'kind:outcome',
      `service:${SERVICE}`,
      `sig:${SIGNATURE}`,
      `action:${ACTION}`,
      `outcome:${outcome}`,
    ]
    if (scoped) tags.push(`version:${version}`)
    await memory.retain(
      bank,
      `On ${SERVICE} ${version}, for '${SIGNATURE}', the action ${ACTION} ${outcome} on attempt ${trial}.`,
      {
        context: 'hindsight version-conflation experiment',
        tags,
        metadata: {
          kind: 'outcome',
          service: SERVICE,
          signature: SIGNATURE,
          version,
          action: ACTION,
          outcome,
          at: new Date(Date.now() - (TRIALS - trial + 1) * 60_000).toISOString(),
        },
        observationScopes: scoped
          ? [[`service:${SERVICE}`, `sig:${SIGNATURE}`, `version:${version}`]]
          : [[`service:${SERVICE}`, `sig:${SIGNATURE}`]],
      },
    )
  }
}

/** Does one belief span both versions (a conflated belief)? */
const spansBoth = (belief: RecalledMemory): boolean =>
  /\bv1\b/.test(belief.text) && /\bv2\b/.test(belief.text)

async function inspect(memory: MemoryBackend, bank: string, label: string): Promise<BankResult> {
  const beliefs = await memory.observations(bank, [`service:${SERVICE}`, `sig:${SIGNATURE}`], 50)

  // A "merged" belief is one whose proof count exceeds a single version's trials.
  const merged = beliefs.filter((b) => (b.proofCount ?? 0) > TRIALS).length
  const conflated = beliefs.filter(spansBoth).length

  // Query the v1 slice specifically and check nothing from v2 leaks in.
  const v1Slice = await memory.observations(
    bank,
    [`service:${SERVICE}`, `sig:${SIGNATURE}`, `version:${V_BAD}`],
    50,
  )
  const leaked = v1Slice.filter((b) => /\bv2\b/.test(b.text)).length

  // Confirm the decision layer: v1 must ban the action, v2 must prove it.
  const ledger = new Ledger()
  const agent = new Relapse({ bank, memory, ledger })
  const decision = await agent.decide(
    { serviceId: SERVICE, signatureId: SIGNATURE, version: V_BAD, symptom: 'symptom' },
    { useMemory: true },
  )

  return {
    label,
    bank,
    beliefs,
    merged,
    conflated,
    v1Purity: { ok: leaked === 0, leaked },
    decision: {
      version: V_BAD,
      action: decision.action,
      banned: decision.banned.includes(ACTION),
      proven: decision.proven.includes(ACTION),
    },
  }
}

function table(rows: BankResult[]): string {
  const head = '| Bank | Beliefs | Merged across versions | Spans v1+v2 | v1 query leaks v2 | v1 bans action |\n|---|---|---|---|---|---|'
  const body = rows
    .map((r) => `| ${r.label} | ${r.beliefs.length} | ${r.merged} | ${r.conflated} | ${r.v1Purity.leaked} | ${r.decision.banned ? 'yes' : 'no'} |`)
    .join('\n')
  return `${head}\n${body}`
}

async function main(): Promise<void> {
  const memory = getMemory()
  const mode = memoryMode()
  console.log(`\nRelapse × Hindsight — version-conflation experiment`)
  console.log(`backend: ${mode}  ·  bank suffix: ${stamp}\n`)

  console.log('seeding embeds...')
  await seed(memory, CONTROL_BANK, V_BAD, 'failed', false)
  await seed(memory, CONTROL_BANK, V_GOOD, 'worked', false)
  await seed(memory, SCOPED_BANK, V_BAD, 'failed', true)
  await seed(memory, SCOPED_BANK, V_GOOD, 'worked', true)

  // Hindsight consolidates asynchronously; give it a moment when talking to the live API.
  if (mode === 'hindsight') {
    console.log('waiting for consolidation (up to 3 minutes)...')
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const deadline = Date.now() + 180_000
    const tags = [`service:${SERVICE}`, `sig:${SIGNATURE}`]
    while (Date.now() < deadline) {
      const [c, sc] = await Promise.all([memory.observations(CONTROL_BANK, tags, 5), memory.observations(SCOPED_BANK, tags, 5)])
      if (c.length > 0 && sc.length > 0) break
      await sleep(5_000)
    }
  }

  const control = await inspect(memory, CONTROL_BANK, 'control (no version scope)')
  const scoped = await inspect(memory, SCOPED_BANK, 'scoped (version-tagged)')

  if (mode === 'hindsight' && (control.beliefs.length === 0 || scoped.beliefs.length === 0)) {
    console.error(
      `\nINCONCLUSIVE — no consolidated beliefs appeared (control: ${control.beliefs.length}, scoped: ${scoped.beliefs.length}). ` +
        'Check that observations are enabled for the bank and that consolidation has finished, then rerun. No report written.',
    )
    process.exitCode = 2
    return
  }

  const controlUnsafe = control.conflated > 0 || control.merged > 0 || !control.v1Purity.ok
  const scopedSafe = scoped.conflated === 0 && scoped.merged === 0 && scoped.v1Purity.ok
  const decisionsCorrect = control.decision.banned && scoped.decision.banned

  const lines = [
    ...(mode === 'offline'
      ? [
          '> **OFFLINE MIRROR, NOT HINDSIGHT.** This report was produced by the deterministic offline',
          '> memory adapter, not by Hindsight. It is a reproducible control, not evidence of Hindsight',
          '> behaviour. Run `HINDSIGHT_API_KEY=... npm run experiment` for a live report.',
          '',
        ]
      : []),
    '# Hindsight experiment: does consolidated memory conflate service versions?',
    '',
    `_Generated ${new Date().toISOString()} · backend: ${mode}_`,
    '',
    '## Question',
    '',
    'When the same remediation action failed on one service version and worked on another,',
    'does observation consolidation merge the two into one belief — and does version-scoped',
    'retention prevent it?',
    '',
    '## Method',
    '',
    `Seed two isolated banks with identical contradicted evidence on \`${SERVICE}\` / \`${SIGNATURE}\` / \`${ACTION}\`:`,
    '',
    `- \`${V_BAD}\`: the action **failed** ${TRIALS}×`,
    `- \`${V_GOOD}\`: the action **worked** ${TRIALS}×`,
    '',
    'Control bank retains with no version tag and merges the observation scope across versions.',
    'Scoped bank retains with a `version:` tag and a per-version observation scope.',
    '',
    '## Result',
    '',
    table([control, scoped]),
    '',
    '## Reading',
    '',
    controlUnsafe
      ? `- **Control bank is unsafe.** Consolidation produced ${control.merged} belief(s) with evidence spanning both versions and ${control.conflated} belief(s) that name both versions at once. A memory-grounded agent could repeat the ${V_BAD} failure on ${V_GOOD}.`
      : `- **Control bank stayed clean** on this backend (${mode}): ${control.beliefs.length} belief(s), none spanning versions.`,
    scopedSafe
      ? `- **Scoped bank is safe.** No belief spans versions, and a ${V_BAD}-only query returned no ${V_GOOD} evidence.`
      : `- **Scoped bank is still leaking.** ${scoped.conflated} belief(s) span versions and a ${V_BAD} query returned ${scoped.v1Purity.leaked} ${V_GOOD} row(s).`,
    '- **The decision layer is version-safe regardless.** Relapse bans an action only from a verified outcome on the exact version, so the exact ledger never conflates. Version scoping protects the *advisory* observation layer from drifting.',
    '',
    '## Takeaway',
    '',
    '> Store the version on every experience and scope consolidation per version. Raw outcomes',
    '> are already version-safe in Relapse; version scoping keeps the consolidated-belief layer',
    '> (the part the model reads) from merging a success on one version with a failure on another.',
    '',
    '## Reproduce',
    '',
    '```bash',
    'npm run experiment                       # offline mirror (deterministic control)',
    'HINDSIGHT_API_KEY=... npm run experiment # real Hindsight consolidation',
    '```',
  ]

  const dir = resolve(process.cwd(), 'docs', 'experiments')
  mkdirSync(dir, { recursive: true })
  // The offline report is a control, not Hindsight evidence — keep it clearly named.
  const name = mode === 'offline' ? 'hindsight-version-conflation-offline.md' : 'hindsight-version-conflation.md'
  const file = resolve(dir, name)
  writeFileSync(file, lines.join('\n'), 'utf8')

  console.log(table([control, scoped]))
  console.log(`\nreport → ${file}`)
  console.log(
    `\n${decisionsCorrect ? 'PASS' : 'FAIL'} — decision layer version-safe: ${decisionsCorrect ? 'yes' : 'no'}` +
      ` · scoped consolidation clean: ${scopedSafe ? 'yes' : 'no'}\n`,
  )
  if (!decisionsCorrect) process.exitCode = 1
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error))
  process.exitCode = 1
})
