import { banner } from './banner.js';
import { config } from './config.js';
import { Context } from './context.js';
import { memoryMode } from './memory.js';
import { buildServer } from './server.js';
import { postgres } from './postgres.js';
import { applyMigrations } from './migrations.js';

async function main(): Promise<void> {
  const ctx = new Context();
  if (postgres && config.database.migrateOnBoot) await applyMigrations(postgres);
  const app = await buildServer(ctx);

  try {
    await app.listen({ port: config.port, host: config.host });
  } catch (err) {
    console.error('failed to start:', err);
    await postgres?.close();
    process.exit(1);
  }

  const shutdown = async () => {
    await app.close();
    await postgres?.close();
    process.exit(0);
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);

  banner({
    port: config.port,
    memory: memoryMode(),
    llm: config.llmOnline ? config.llm.model : 'offline-heuristic',
    bank: ctx.bank,
  });
}

void main();
