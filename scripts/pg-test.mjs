#!/usr/bin/env node
/**
 * Run the real PostgreSQL integration tests against an ephemeral embedded
 * PostgreSQL cluster. No external database or root access is needed.
 *
 *   1. Start a throwaway PostgreSQL cluster on an ephemeral port.
 *   2. Apply the SQL migrations as the owner role, create the restricted
 *      runtime login and grant it the relapse_app group role.
 *   3. Run `vitest run test/database.test.ts` with TEST_DATABASE_URL and
 *      TEST_MIGRATION_DATABASE_URL set.
 *   4. Stop the cluster.
 *
 * The cluster data directory is temporary and deleted on stop.
 */
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import postgres from 'postgres';

const port = Number(process.env.PG_TEST_PORT ?? 55433);
const dir = await mkdtemp(join(tmpdir(), 'relapse-pg-'));
const owner = 'postgres';
const ownerPassword = 'postgres-owner-test';
const runtimeRole = 'relapse_runtime';
const runtimePassword = 'runtime-test-password';
const database = 'relapse_test';

const pg = new EmbeddedPostgres({
  databaseDir: dir,
  user: owner,
  password: ownerPassword,
  port,
  persistent: false,
  autoRehydrateSymlinks: true,
  onLog: (message) => {
    if (process.env.PG_TEST_VERBOSE === '1') process.stdout.write(String(message));
  },
  onError: (message) => process.stderr.write(`[postgres] ${String(message)}\n`),
});

let exitCode = 1;
try {
  await pg.initialise();
  await pg.start();
  await pg.createDatabase(database);

  const adminUrl = `postgres://${owner}:${ownerPassword}@127.0.0.1:${port}/${database}`;
  const admin = postgres(adminUrl, { max: 1, prepare: false });
  try {
    // Apply migrations first so the relapse_app role exists, then create the
    // runtime login and grant the group role.
    const { Database } = await import('../server/src/database.ts');
    await Database.migrate(adminUrl);
    await admin.unsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${runtimeRole}') THEN
          CREATE ROLE ${runtimeRole} LOGIN NOINHERIT PASSWORD '${runtimePassword}';
        END IF;
      END
      $$;
      ALTER ROLE ${runtimeRole} LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS PASSWORD '${runtimePassword}';
      GRANT relapse_app TO ${runtimeRole};
      GRANT CONNECT ON DATABASE ${database} TO ${runtimeRole};
    `);
  } finally {
    await admin.end({ timeout: 5 });
  }

  const runtimeUrl = `postgres://${runtimeRole}:${runtimePassword}@127.0.0.1:${port}/${database}`;
  const child = spawn(
    process.execPath,
    [join(process.cwd(), 'node_modules/vitest/vitest.mjs'), 'run', '--fileParallelism=false', 'test/database.test.ts', 'test/db-api.test.ts', 'test/pg-performance.test.ts'],
    {
      cwd: join(process.cwd(), 'server'),
      stdio: 'inherit',
      env: {
        ...process.env,
        TEST_DATABASE_URL: runtimeUrl,
        TEST_MIGRATION_DATABASE_URL: adminUrl,
        RELAPSE_OFFLINE: '1',
      },
    },
  );
  exitCode = await new Promise((resolve) => child.on('exit', (code) => resolve(code ?? 1)));
} catch (error) {
  console.error('PostgreSQL integration setup failed:', error);
} finally {
  await pg.stop().catch(() => {});
  await rm(dir, { recursive: true, force: true }).catch(() => {});
}
process.exit(exitCode);
