#!/usr/bin/env node
/**
 * Export the live bank's configuration as a Hindsight bank template (P1-6).
 *
 *   HINDSIGHT_API_KEY=... npm run bank-template      # writes contrib/bank-template.json
 *
 * The committed template must be the *real* output of Hindsight's export endpoint,
 * never hand-written. This script:
 *   1. refuses to run against the offline mirror (there is nothing live to export);
 *   2. fetches the template schema so we can sanity-check the manifest shape;
 *   3. calls `GET /v1/default/banks/{bank_id}/export`;
 *   4. validates the manifest, then writes it to `contrib/bank-template.json`.
 *
 * The manifest can be imported into another bank with
 * `POST /v1/default/banks/{bank_id}/import` (see contrib/README.md).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../server/src/config.js';
import { memoryMode } from '../server/src/memory.js';

const OUT_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'contrib', 'bank-template.json');

interface BankTemplateManifest {
  version?: string;
  bank?: Record<string, unknown> | null;
  mental_models?: unknown[] | null;
  directives?: unknown[] | null;
}

function validate(manifest: BankTemplateManifest): void {
  if (!manifest || typeof manifest !== 'object') throw new Error('export returned no manifest');
  if (typeof manifest.version !== 'string' || !manifest.version) throw new Error('manifest is missing a `version`');
  for (const key of ['bank', 'mental_models', 'directives'] as const) {
    const value = manifest[key];
    if (value == null) continue;
    if (key === 'bank' && typeof value !== 'object') throw new Error('manifest `bank` must be an object');
    if (key !== 'bank' && !Array.isArray(value)) throw new Error(`manifest \`${key}\` must be an array`);
  }
  const allowed = new Set(['version', 'bank', 'mental_models', 'directives']);
  const unexpected = Object.keys(manifest).filter((key) => !allowed.has(key));
  if (unexpected.length) throw new Error(`manifest has unexpected top-level field(s): ${unexpected.join(', ')}`);
}

async function get(path: string): Promise<unknown> {
  const res = await fetch(`${config.hindsight.baseUrl}${path}`, {
    headers: { Authorization: `Bearer ${config.hindsight.apiKey}` },
  });
  if (!res.ok) throw new Error(`GET ${path} -> ${res.status} ${res.statusText}`);
  return res.json();
}

async function main(): Promise<void> {
  if (memoryMode() === 'offline') {
    console.error(
      '\nnpm run bank-template refused.\n' +
        'memoryMode() is "offline" — there is no live Hindsight bank to export.\n' +
        'Set HINDSIGHT_API_KEY and rerun. Never hand-write contrib/bank-template.json.\n',
    );
    process.exitCode = 2;
    return;
  }

  console.log(`\nRelapse — export bank template`);
  console.log(`backend: ${memoryMode()}  ·  bank: ${config.bankId}\n`);

  const schema = (await get('/v1/bank-template-schema')) as Record<string, unknown>;
  console.log(`schema keys: ${Object.keys(schema).sort().join(', ') || '(none)'}`);

  const manifest = (await get(`/v1/default/banks/${config.bankId}/export`)) as BankTemplateManifest;
  validate(manifest);

  mkdirSync(dirname(OUT_PATH), { recursive: true });
  writeFileSync(OUT_PATH, `${JSON.stringify(manifest, null, 2)}\n`);

  console.log(`wrote ${OUT_PATH}`);
  console.log(
    `  version ${manifest.version}  ·  ${manifest.directives?.length ?? 0} directive(s)  ·  ` +
      `${manifest.mental_models?.length ?? 0} mental model(s)\n`,
  );
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});
