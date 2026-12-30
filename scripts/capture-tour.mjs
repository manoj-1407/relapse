#!/usr/bin/env node
/**
 * Capture a recorded Watch Story walkthrough from a running Relapse deployment.
 *
 *   RELAPSE_URL=https://relapse-k19v.onrender.com node scripts/capture-tour.mjs
 *
 * The script visits the public API like a new visitor and stores the real
 * responses (both scenarios, red-team, lessons, proof) in
 * docs/experiments/tour-recording-<date>.json. The recorded walkthrough mode in
 * the UI replays exactly these values, labelled as recorded, without live calls.
 * Nothing here is fabricated or edited.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const base = (process.env.RELAPSE_URL ?? 'https://relapse-k19v.onrender.com').replace(/\/$/, '');
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
let cookie = '';

function absorb(res) {
  const raw = res.headers.getSetCookie?.() ?? [];
  if (raw.length) cookie = raw.map((entry) => entry.split(';')[0]).join('; ');
}
const jsonHeaders = () => ({ 'content-type': 'application/json', ...(cookie ? { cookie } : {}) });

async function runJob(id) {
  const startedAt = Date.now();
  const res = await fetch(`${base}/api/scenario/jobs`, {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify({ id }),
  });
  absorb(res);
  const text = await res.text();
  if (!res.ok) throw new Error(`start ${id}: ${res.status} ${text.slice(0, 300)}`);
  let snapshot = JSON.parse(text);
  let events = 0;
  let firstEventMs = null;
  if (snapshot.state === 'running') {
    const sse = await fetch(`${base}/api/scenario/jobs/${snapshot.id}/events`, {
      headers: cookie ? { cookie } : {},
    });
    if (!sse.ok || !sse.body) throw new Error(`events ${id}: ${sse.status}`);
    const reader = sse.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let terminal = false;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true }).replace(/\r\n/g, '\n');
      let sep;
      while ((sep = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        const event = /event: ([^\n]+)/.exec(frame)?.[1] ?? '';
        const dataLine = frame.split('\n').find((line) => line.startsWith('data: ')) ?? '';
        if (!dataLine) continue;
        const data = JSON.parse(dataLine.slice(6));
        if (event === 'progress') {
          events += 1;
          if (firstEventMs === null) firstEventMs = Date.now() - startedAt;
        }
        if (event === 'done') {
          snapshot = data;
          terminal = true;
        }
        if (event === 'error') throw new Error(`job ${id} failed: ${data.error ?? 'unknown'}`);
      }
    }
    if (!terminal) {
      // Stream dropped: fall back to polling the same server-side job.
      const deadline = Date.now() + 10 * 60_000;
      for (;;) {
        const res2 = await fetch(`${base}/api/scenario/jobs/${snapshot.id}`, { headers: cookie ? { cookie } : {} });
        snapshot = await res2.json();
        if (snapshot.state !== 'running') break;
        if (Date.now() > deadline) throw new Error(`job ${id} did not finish within 10 minutes`);
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  }
  const elapsed = Date.now() - startedAt;
  if (snapshot.state !== 'done' || !snapshot.result) {
    throw new Error(`job ${id} ended in state ${snapshot.state}: ${snapshot.error ?? 'no result'}`);
  }
  console.log(`${id}: ${(elapsed / 1000).toFixed(1)}s, ${events} progress events, first in ${firstEventMs}ms, firstDecisionMs=${snapshot.firstDecisionMs}`);
  return snapshot;
}

async function runSingle(path, init) {
  const res = await fetch(base + path, {
    ...init,
    headers: { ...jsonHeaders(), ...(init?.headers ?? {}) },
  });
  absorb(res);
  const text = await res.text();
  if (!res.ok) throw new Error(`${path}: ${res.status} ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

const version = await fetch(base + '/api/version').then((r) => r.json());
const config = await fetch(base + '/api/config').then((r) => r.json());
console.log(`target ${base} at commit ${version.commit ?? 'unknown'}`);

const migration = await runJob('migration');
const onboarding = await runJob('onboarding');
const redteam = await runSingle('/api/redteam', {
  method: 'POST',
  body: JSON.stringify({ serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v1' }),
});
// Reflect and prove against the bank the onboarding run actually wrote to.
const storyBank = onboarding.result?.bank;
const bankQuery = storyBank ? `?bank=${encodeURIComponent(storyBank)}` : '';
const lessons = await runSingle(`/api/lessons${bankQuery}`);
const proof = await runSingle(`/api/proof${bankQuery}`);

const capturedAt = new Date().toISOString();
const date = capturedAt.slice(0, 10);
const recording = {
  recorded: true,
  capturedAt,
  commit: version.commit ?? 'unknown',
  model: config.model ?? 'unknown',
  memoryMode: config.memoryMode ?? 'unknown',
  note: 'Real responses captured from the live deployment. The recorded walkthrough replays these values without making API calls and is labelled recorded in the UI.',
  steps: {
    'scenario-migration': migration.result,
    'scenario-onboarding': onboarding.result,
    redteam,
    lessons,
    proof,
  },
};
const out = join(root, 'docs', 'experiments', `tour-recording-${date}.json`);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(recording, null, 2) + '\n');
console.log(`wrote ${out}`);

// Print the latency waterfall data captured from the live jobs.
for (const [name, job] of [['migration', migration], ['onboarding', onboarding]]) {
  console.log(`\n── ${name} ──`);
  console.log(`firstDecisionMs: ${job.firstDecisionMs}`);
  console.log(`totalMs: ${job.timing?.totalMs}`);
  const ops = Object.entries(job.timing?.operations ?? {}).sort((a, b) => b[1].totalMs - a[1].totalMs);
  for (const [op, stat] of ops) console.log(`  ${op}: count=${stat.count} total=${stat.totalMs}ms max=${stat.maxMs}ms errors=${stat.errors}`);
  const slowest = job.timing?.slowest ?? [];
  for (const span of slowest.slice(0, 8)) console.log(`  span ${span.name} @${span.startMs}ms took ${span.ms}ms ok=${span.ok}`);
}
