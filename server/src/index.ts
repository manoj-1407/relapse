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
}

void main().catch((error: unknown) => {
  console.error('startup failed:', error);
  process.exitCode = 1;
});
