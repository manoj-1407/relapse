import { banner } from './banner.js';
import { config } from './config.js';
import { Context } from './context.js';
import { memoryMode } from './memory.js';
import { buildServer } from './server.js';

async function main(): Promise<void> {
  const ctx = new Context();
  await ctx.initialize();
  const app = await buildServer(ctx);

  try {
    await app.listen({ port: config.port, host: config.host });
  } catch (err) {
    console.error('failed to start:', err);
    process.exit(1);
  }

  banner({
    port: config.port,
    memory: memoryMode(),
    llm: config.llmOnline ? config.llm.model : 'offline-heuristic',
    bank: ctx.bank,
  });

  // Drain in-flight requests and release the database pool on shutdown so
  // rolling deploys and container stops do not drop connections.
  let closing = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (closing) return;
    closing = true;
    console.info(`[relapse] received ${signal}, shutting down`);
    const timer = setTimeout(() => process.exit(1), 10_000);
    timer.unref();
    try {
      await app.close();
      process.exit(0);
    } catch (err) {
      console.error('[relapse] shutdown failed', err);
      process.exit(1);
    }
  };
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => void shutdown(signal));
}

void main().catch((error: unknown) => {
  console.error('startup failed:', error);
  process.exitCode = 1;
});
