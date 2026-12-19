import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';

function boundedInteger(value, fallback, min, max, name) {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}.`);
  }
  return parsed;
}

const port = boundedInteger(process.env.BENCHMARK_PORT, 8897, 1024, 65535, 'BENCHMARK_PORT');
const rounds = boundedInteger(process.env.BENCHMARK_ROUNDS, 5, 1, 20, 'BENCHMARK_ROUNDS');
const output = process.env.BENCHMARK_OUTPUT;
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['--import', 'tsx', 'server/src/index.ts'], {
  cwd: process.cwd(),
  env: { ...process.env, PORT: String(port), RELAPSE_OFFLINE: '1', RELAPSE_BENCHMARK: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let logs = '';
server.stdout.on('data', (chunk) => { logs += chunk.toString(); });
server.stderr.on('data', (chunk) => { logs += chunk.toString(); });

const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)] ?? 0;
};

const summarize = (runs, side) => {
  const metrics = runs.map((run) => run[side]);
  const incidents = metrics.reduce((sum, item) => sum + item.incidents, 0);
  const ok = metrics.reduce((sum, item) => sum + item.ok, 0);
  const mttr = metrics.reduce((sum, item) => sum + item.mttrMin, 0);
  const repeats = metrics.reduce((sum, item) => sum + item.repeatMistakes, 0);
  const pages = metrics.reduce((sum, item) => sum + item.pages, 0);
  const memoryHits = metrics.reduce((sum, item) => sum + item.memoryHits, 0);
  return {
    incidents,
    resolved: ok,
    resolutionRate: incidents ? Number((ok / incidents).toFixed(4)) : 0,
    meanSimulatedMttrMinutes: incidents ? Number((mttr / incidents).toFixed(2)) : 0,
    repeatedMistakes: repeats,
    escalations: pages,
    memoryHits,
    memoryHitRate: incidents ? Number((memoryHits / incidents).toFixed(4)) : 0,
  };
};

async function waitForHealth() {
  const until = Date.now() + 40_000;
  while (Date.now() < until) {
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) return;
    } catch {}
    await sleep(250);
  }
  throw new Error(`Benchmark server did not become healthy. ${logs.slice(-2000)}`);
}

async function main() {
  await waitForHealth();
  const catalog = await fetch(`${base}/api/scenarios`).then((response) => {
    if (!response.ok) throw new Error(`Scenario catalog returned ${response.status}`);
    return response.json();
  });
  if (!Array.isArray(catalog) || catalog.length === 0) throw new Error('No benchmark scenarios are registered.');

  const results = {};
  for (const scenario of catalog) {
    const runs = [];
    const latencies = [];
    for (let round = 0; round < rounds; round += 1) {
      const started = performance.now();
      const response = await fetch(`${base}/api/scenario`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: scenario.id }),
      });
      const elapsed = performance.now() - started;
      if (!response.ok) throw new Error(`Scenario ${scenario.id} failed with HTTP ${response.status}`);
      const result = await response.json();
      if (!result.off?.metrics || !result.on?.metrics) throw new Error(`Scenario ${scenario.id} returned incomplete metrics`);
      if (result.off.metrics.incidents !== scenario.size || result.on.metrics.incidents !== scenario.size) {
        throw new Error(`Scenario ${scenario.id} returned an unexpected incident count`);
      }
      runs.push({ off: result.off.metrics, on: result.on.metrics });
      latencies.push(elapsed);
    }
    results[scenario.id] = {
      name: scenario.name,
      rounds,
      incidentsPerRound: scenario.size,
      stateless: summarize(runs, 'off'),
      memoryBacked: summarize(runs, 'on'),
      requestLatencyMs: {
        median: Number(percentile(latencies, 0.5).toFixed(1)),
        p95: Number(percentile(latencies, 0.95).toFixed(1)),
      },
    };
  }

  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    environment: 'forced-offline deterministic simulation',
    rounds,
    scenarios: results,
  };
  const serialized = JSON.stringify(report, null, 2);
  process.stdout.write(`${serialized}\n`);
  if (output) await writeFile(output, serialized + '\n');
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
