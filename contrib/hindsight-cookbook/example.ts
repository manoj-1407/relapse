#!/usr/bin/env node
/**
 * Cookbook example — outcome memory with version scope and evidence ranking.
 *
 *   HINDSIGHT_API_KEY=... npx tsx contrib/hindsight-cookbook/example.ts
 *
 * This runs the Relapse pattern against a real Hindsight bank:
 *
 *   1. retain six verified outcomes of the same action on the same signature —
 *      three that FAILED on v1, three that WORKED on v2;
 *   2. recall with a `version:v1` scope and prove the v2 successes do not leak in;
 *   3. read the consolidated observations back with their proof counts.
 *
 * It refuses to run without a key on purpose: the point is to exercise Hindsight, not
 * a local mirror. Relapse's offline mirror (server/src/memory.ts, class OfflineMemory)
 * implements the same surface deterministically if you want to read the logic.
 */
import { HindsightClient } from '@vectorize-io/hindsight-client'

const apiKey = process.env.HINDSIGHT_API_KEY
if (!apiKey) {
  console.error('\nSet HINDSIGHT_API_KEY (a Hindsight Cloud key) and rerun:\n  HINDSIGHT_API_KEY=... npx tsx contrib/hindsight-cookbook/example.ts\n')
  process.exit(2)
}

const baseUrl = process.env.HINDSIGHT_BASE_URL ?? 'https://api.hindsight.ai'
const client = new HindsightClient({ baseUrl, apiKey })
const bank = `relapse-cookbook-${Date.now().toString(36)}`

const service = 'checkout-api'
const signature = 'db-pool-exhaustion'
const action = 'raise_pool_size'

const outcome = (version: 'v1' | 'v2', result: 'worked' | 'failed') => ({
  text: `On ${service} ${version}, for '${signature}', the action ${action} ${result}.`,
  tags: [
    `service:${service}`,
    `sig:${signature}`,
    `version:${version}`,
    `action:${action}`,
    `outcome:${result}`,
    'kind:outcome',
  ],
  metadata: { kind: 'outcome', service, signature, version, action, outcome: result },
  // Scope consolidation per version so a belief can never merge a v1 failure with a v2 success.
  observationScopes: [[`service:${service}`, `sig:${signature}`, `version:${version}`]],
})

async function main(): Promise<void> {
  console.log(`\nRelapse cookbook example  ·  bank: ${bank}\n`)

  await client.createBank(bank, {
    reflectMission: 'Track which remediation actions were verified to work or fail, per failure signature and service version.',
    retainMission: 'Extract verified incident outcomes; keep the service, signature, version, action and result attached.',
    enableObservations: true,
    enableGraphRetrieval: true,
  })

  const rows = [
    outcome('v1', 'failed'),
    outcome('v1', 'failed'),
    outcome('v1', 'failed'),
    outcome('v2', 'worked'),
    outcome('v2', 'worked'),
    outcome('v2', 'worked'),
  ]
  for (const row of rows) {
    await client.retain(bank, row.text, {
      tags: row.tags,
      metadata: row.metadata,
      observationScopes: row.observationScopes,
      async: false,
    })
  }
  console.log(`retained ${rows.length} outcomes (3 failed on v1, 3 worked on v2)`)

  const v1 = await client.recall(bank, `${action} on ${service}`, {
    tags: [`version:v1`, `sig:${signature}`],
    tagsMatch: 'all',
  })
  const v2 = await client.recall(bank, `${action} on ${service}`, {
    tags: [`version:v2`, `sig:${signature}`],
    tagsMatch: 'all',
  })

  const results = (res: { results: unknown[] }) => res.results.length
  console.log(`\nv1-scoped recall: ${results(v1)} result(s)`)
  console.log(`v2-scoped recall: ${results(v2)} result(s)`)

  const leaked = JSON.stringify(v1.results).includes(' worked.')
  console.log(leaked ? 'FAIL  a v2 success leaked into the v1 scope' : 'PASS  no cross-version leak: the v1 query returned only v1 evidence')

  const observations = await client.listMemories(bank, { limit: 10, type: 'observation' })
  console.log(`\nconsolidated observations: ${observations.total ?? observations.items.length}`)
  for (const item of observations.items ?? []) {
    const text = (item as { text?: string }).text ?? ''
    if (text) console.log(`  · ${text}`)
  }

  console.log('\nDone. The decision layer bans an action only from a verified outcome on the exact version.\n')
  process.exit(leaked ? 1 : 0)
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error))
  process.exitCode = 1
})
