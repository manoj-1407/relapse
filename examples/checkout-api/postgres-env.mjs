/**
 * Start a throwaway PostgreSQL cluster for the checkout demo.
 *
 * Uses the embedded PostgreSQL binary that the PostgreSQL tests already use, so
 * the demo needs no Docker daemon, no root access and no external database. The
 * cluster listens on 127.0.0.1 only, and its data directory is deleted on stop.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

export async function startPostgres({
  port = 55440,
  database = 'checkout_demo',
  user = 'postgres',
  password = 'postgres-owner-test',
  verbose = false,
} = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'relapse-checkout-pg-'));
  const pg = new EmbeddedPostgres({
    databaseDir: dir,
    user,
    password,
    port,
    persistent: false,
    autoRehydrateSymlinks: true,
    onLog: (message) => {
      if (verbose) process.stdout.write(String(message));
    },
    onError: (message) => process.stderr.write(`[postgres] ${String(message)}\n`),
  });

  await pg.initialise();
  await pg.start();
  await pg.createDatabase(database);

  return {
    url: `postgres://${user}:${encodeURIComponent(password)}@127.0.0.1:${port}/${database}`,
    host: '127.0.0.1',
    port,
    database,
    async stop() {
      await pg.stop().catch(() => {});
      await rm(dir, { recursive: true, force: true }).catch(() => {});
    },
  };
}
