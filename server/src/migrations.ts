import { readdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Postgres } from './postgres.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

export async function applyMigrations(db: Postgres): Promise<void> {
  await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
  const files = (await readdir(root)).filter((file) => /^\d+_[a-z0-9_-]+\.sql$/.test(file)).sort();
  for (const file of files) {
    const result = await db.query<{ name: string; checksum: string }>('SELECT name, checksum FROM schema_migrations WHERE name = $1', [file]);
    const sql = await readFile(resolve(root, file), 'utf8');
    const { createHash } = await import('node:crypto');
    const checksum = createHash('sha256').update(sql).digest('hex');
    if (result.rowCount) {
      if (result.rows[0]?.checksum !== checksum) throw new Error(`Migration checksum changed: ${file}`);
      continue;
    }
    await db.transaction(async (client) => {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)', [file, checksum]);
    });
  }
}
