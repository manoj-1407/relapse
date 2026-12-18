import type { IncidentResult, Metrics, SeriesPoint } from './types.js';

export function emptyMetrics(): Metrics {
  return {
    incidents: 0,
    ok: 0,
    bad: 0,
    pages: 0,
    mttrMin: 0,
    tokens: 0,
    memoryHits: 0,
    firstTrySuccess: 0,
    repeatMistakes: 0,
    memoryHitRate: 0,
  };
}

export function accumulate(m: Metrics, r: IncidentResult): void {
  m.incidents += 1;
  if (r.ok) m.ok += 1;
  if (r.verdict === 'bad') m.bad += 1;
  if (r.paged) m.pages += 1;
  m.mttrMin += r.mttrMin;
  m.tokens += r.decision.tokens;
  if (r.decision.memoryUsed) m.memoryHits += 1;
  if (r.repeatedMistake) m.repeatMistakes += 1;
}

export function finalize(m: Metrics): Metrics {
  const n = m.incidents || 1;
  m.firstTrySuccess = m.ok / n;
  m.memoryHitRate = m.memoryHits / n;
  return m;
}

/** Build the per-incident time series used by the charts. */
export function series(results: IncidentResult[], window = 5): SeriesPoint[] {
  let cumulative = 0;
  return results.map((r, i) => {
    cumulative += r.mttrMin;
    const from = Math.max(0, i - window + 1);
    const slice = results.slice(from, i + 1);
    const rollingSuccess = slice.filter((s) => s.ok).length / slice.length;
    return {
      index: r.index,
      label: `${r.incident.serviceId} · ${r.incident.version}`,
      ok: r.ok,
      paged: r.paged,
      mttrMin: r.mttrMin,
      cumulativeMttr: cumulative,
      rollingSuccess,
    };
  });
}
