#!/usr/bin/env node
/**
 * Seed the operator workspace with the synthetic incident corpus (P1-4).
 *
 *   npm run seed
 *
 * What it does, honestly:
 *   - always loads and validates `data/incidents/incidents.json` (30+ incidents)
 *     against the catalog, so a broken corpus fails loudly here, never in prod;
 *   - if the operator Postgres is configured (`DATABASE_URL` + `RELAPSE_DB_ENABLED=1`),
 *     writes the worked/failed outcomes into the workspace through the same
 *     idempotent path the server uses, so re-running never double-writes;
 *   - if it is not configured, it validates and reports and writes nothing.
 *
 * It never touches live Hindsight evidence and never fabricates a result.
 */
import { Context } from '../server/src/context.js';
import { datasetOutcomes, datasetSummary, loadDataset } from '../server/src/dataset.js';

function printSummary(): void {
  const summary = datasetSummary(loadDataset());
  console.log('\nRelapse — incident corpus seed');
  console.log(`  incidents   ${summary.incidents}`);
  console.log(`  services    ${summary.services}`);
  console.log(`  signatures  ${summary.signatures}`);
  console.log(`  versions    ${summary.versions.join(', ')}`);
  console.log(`  outcomes    ${summary.worked} worked, ${summary.failed} failed`);
  console.log('  by signature:');
  for (const entry of summary.bySignature) console.log(`    ${String(entry.count).padStart(3)}  ${entry.signatureId.padEnd(20)} ${entry.title}`);
}

async function main(): Promise<void> {
  const dataset = loadDataset();
  printSummary();
  console.log(`\n  provenance: ${dataset.provenance}\n`);

  const rows = datasetOutcomes(dataset);

  const ctx = new Context();
  if (!ctx.database) {
    console.log(`  PostgreSQL is not configured (set DATABASE_URL and RELAPSE_DB_ENABLED=1 to persist).`);
    console.log(`  Validated ${dataset.incidents.length} incidents and ${rows.length} outcome rows. Nothing written.\n`);
    return;
  }

  await ctx.initialize();
  if (!ctx.database.ready) throw new Error('PostgreSQL is configured but not ready; run `npm run migrate` first.');

  const imported = await ctx.database.importOutcomes(ctx.bank, rows);
  console.log(`  imported ${imported} outcome row(s) into workspace bank "${ctx.bank}" (idempotent — re-runs are no-ops).\n`);
  await ctx.database.close();
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});
