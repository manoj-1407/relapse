import { config } from './config.js';
import { Database } from './database.js';

async function main(): Promise<void> {
  if (!config.database.migrationUrl) {
    throw new Error('DATABASE_MIGRATION_URL must be configured with a migration-role connection string.');
  }
  await Database.migrate(config.database.migrationUrl);
  process.stdout.write('PostgreSQL migrations applied successfully.\n');
}

main().catch((error: unknown) => {
  console.error('PostgreSQL migration failed:', error);
  process.exitCode = 1;
});
