#!/usr/bin/env node
/**
 * Measure one live scenario job on a running Relapse deployment and print its
 * timing waterfall. Used before/after optimization; makes no file changes.
 *
 *   RELAPSE_URL=https://relapse-k19v.onrender.com node scripts/scenario-timing.mjs [migration|onboarding]
 */
const base = (process.env.RELAPSE_URL ?? 'https://relapse-k19v.onrender.com').replace(/\/$/, '');
const id = process.argv[2] ?? 'migration';
let cookie = '';

const startedAt = Date.now();
const startRes = await fetch(`${base}/api/scenario/jobs`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ id }),
});
const setCookie = startRes.headers.getSetCookie?.() ?? [];
if (setCookie.length) cookie = setCookie.map((entry) => entry.split(';')[0]).join('; ');
const startedText = await startRes.text();
if (!startRes.ok) {
  console.error(`start failed: ${startRes.status} ${startedText.slice(0, 300)}`);
  process.exit(1);
}
const job = JSON.parse(startedText);
console.log(`start POST ${startRes.status} in ${Date.now() - startedAt}ms, job ${job.id}`);

const firstProgressAt = {};
const lastProgressAt = {};
const sse = await fetch(`${base}/api/scenario/jobs/${job.id}/events`, { headers: cookie ? { cookie } : {} });
if (!sse.ok || !sse.body) {
  console.error(`events failed: ${sse.status}`);
  process.exit(1);
}
const reader = sse.body.getReader();
const decoder = new TextDecoder();
let buffer = '';
let snapshot = job;
let progressCount = 0;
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
    const now = Date.now() - startedAt;
    if (event === 'progress') {
      progressCount += 1;
      const key = data.progress?.phase ?? 'unknown';
      if (firstProgressAt[key] === undefined) firstProgressAt[key] = now;
      lastProgressAt[key] = now;
      const decision = data.progress?.decision;
      if (decision && progressCount <= 3) {
        console.log(`  progress #${progressCount} @${now}ms ${data.progress.completed}/${data.progress.total} ${key}: ${decision.action} (${decision.verdict}, ${decision.source}${decision.repeatedMistake ? ', repeat' : ''})`);
      }
    }
    if (event === 'done') {
      snapshot = data;
      terminal = true;
    }
    if (event === 'error') {
      console.error(`job failed: ${data.error}`);
      process.exit(1);
    }
  }
}
if (!terminal) {
  snapshot = await fetch(`${base}/api/scenario/jobs/${job.id}`, { headers: cookie ? { cookie } : {} }).then((r) => r.json());
}
const total = Date.now() - startedAt;
console.log(`\nstate=${snapshot.state} total=${total}ms firstDecisionMs=${snapshot.firstDecisionMs} progressEvents=${progressCount}`);
console.log(`phase windows: ${Object.keys(firstProgressAt).map((key) => `${key} ${firstProgressAt[key]}–${lastProgressAt[key]}ms`).join(', ')}`);
console.log('\noperations (by total time):');
for (const [op, stat] of Object.entries(snapshot.timing?.operations ?? {}).sort((a, b) => b[1].totalMs - a[1].totalMs)) {
  console.log(`  ${op.padEnd(42)} count=${String(stat.count).padStart(3)} total=${String(stat.totalMs).padStart(6)}ms max=${String(stat.maxMs).padStart(5)}ms errors=${stat.errors}`);
}
console.log('\nslowest spans:');
for (const span of snapshot.timing?.slowest ?? []) {
  console.log(`  @${String(span.startMs).padStart(6)}ms ${String(span.ms).padStart(6)}ms ${span.ok ? 'ok  ' : 'FAIL'} ${span.name}`);
}
if (snapshot.result) {
  console.log('\nresults:', JSON.stringify({
    off: { ok: snapshot.result.off.metrics.ok, repeats: snapshot.result.off.metrics.repeatMistakes, tokens: snapshot.result.off.metrics.tokens },
    on: { ok: snapshot.result.on.metrics.ok, repeats: snapshot.result.on.metrics.repeatMistakes, tokens: snapshot.result.on.metrics.tokens },
  }));
}
