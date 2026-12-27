import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import autocannon from 'autocannon';

/**
 * Load test for a crowded demo: 50 concurrent visitors against the running API.
 *
 * Runs the server with RELAPSE_OFFLINE=1 (deterministic, no external calls) and
 * drives three routes at 50 connections: a liveness read, a config read, and the
 * scenario write path that each judge's "Run comparison" click hits. Records
 * p50/p95/p99 and the error rate, and fails (exit 1) if any 5xx appears.
 */

const port = Number(process.env.LOADTEST_PORT ?? 8899);
const connections = Number(process.env.LOADTEST_CONNECTIONS ?? 50);
const duration = Number(process.env.LOADTEST_SECONDS ?? 10);
const output = process.env.LOADTEST_OUTPUT;
const base = `http://127.0.0.1:${port}`;

const server = spawn(process.execPath, ['--import', 'tsx', 'server/src/index.ts'], {
  cwd: process.cwd(),
  env: { ...process.env, PORT: String(port), RELAPSE_OFFLINE: '1', RELAPSE_BENCHMARK: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let logs = '';
server.stdout.on('data', (chunk) => { logs += chunk.toString(); });
server.stderr.on('data', (chunk) => { logs += chunk.toString(); });

function run(opts) {
  return new Promise((resolve, reject) => {
    autocannon({ ...opts, connections, duration }, (error, result) => (error ? reject(error) : resolve(result)));
  });
}

async function waitForHealth() {
  const until = Date.now() + 40_000;
  while (Date.now() < until) {
    try {
      if ((await fetch(`${base}/api/health`)).ok) return;
    } catch {}
    await sleep(250);
  }
  throw new Error(`Load-test server did not become healthy. ${logs.slice(-2000)}`);
}

const round = (value) => Number((value ?? 0).toFixed(2));

const cases = [
  { name: 'GET /api/health', opts: { url: `${base}/api/health` } },
  { name: 'GET /api/config', opts: { url: `${base}/api/config` } },
  {
    name: 'POST /api/scenario',
    opts: {
      url: `${base}/api/scenario`,
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'migration' }),
    },
  },
];

async function main() {
  await waitForHealth();
  const results = [];
  let serverErrors = 0;

  for (const testCase of cases) {
    const result = await run(testCase.opts);
    const fiveXx = result['5xx'] ?? 0;
    serverErrors += fiveXx;
    results.push({
      route: testCase.name,
      requests: result.requests.total,
      rps: round(result.requests.average),
      p50Ms: round(result.latency.p50),
      // autocannon reports p97.5 (not p95); label it honestly.
      p975Ms: round(result.latency.p97_5),
      p99Ms: round(result.latency.p99),
      non2xx: result.non2xx ?? 0,
      fiveXx,
      timeouts: result.timeouts ?? 0,
    });
  }

  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    environment: 'forced-offline deterministic simulation, single process, same host',
    connections,
    durationSeconds: duration,
    routes: results,
  };

  const header = '| Route | Requests | Req/s | p50 | p97.5 | p99 | non-2xx | 5xx | Timeouts |';
  const divider = '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |';
  const rows = results.map(
    (r) => `| ${r.route} | ${r.requests} | ${r.rps} | ${r.p50Ms} ms | ${r.p975Ms} ms | ${r.p99Ms} ms | ${r.non2xx} | ${r.fiveXx} | ${r.timeouts} |`,
  );
  process.stdout.write(`${[header, divider, ...rows].join('\n')}\n`);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (output) await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);

  if (serverErrors > 0) {
    process.stderr.write(`\nLoad test failed: ${serverErrors} server (5xx) responses.\n`);
    process.exitCode = 1;
  }
}

try {
  await main();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exitCode = 1;
} finally {
  server.kill('SIGTERM');
  await sleep(300);
}
