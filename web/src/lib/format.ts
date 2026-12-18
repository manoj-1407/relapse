import { clsx, type ClassValue } from 'clsx'

export const cn = (...inputs: ClassValue[]) => clsx(inputs)

/** 0.72 -> "72%" */
export const pct = (n: number | undefined, digits = 0): string =>
  n === undefined || Number.isNaN(n) ? '—' : `${(n * 100).toFixed(digits)}%`

export const num = (n: number | undefined): string =>
  n === undefined || Number.isNaN(n) ? '—' : n.toLocaleString('en-US')

/** 138 -> "2h 18m", 42 -> "42m" */
export function mins(n: number | undefined): string {
  if (n === undefined || Number.isNaN(n)) return '—'
  const rounded = Math.round(n)
  if (rounded < 60) return `${rounded}m`
  const h = Math.floor(rounded / 60)
  const m = rounded % 60
  return m ? `${h}h ${m}m` : `${h}h`
}

/** 1284 -> "1.3k" */
export function compact(n: number | undefined): string {
  if (n === undefined || Number.isNaN(n)) return '—'
  if (Math.abs(n) < 1000) return String(Math.round(n))
  if (Math.abs(n) < 1_000_000) return `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}k`
  return `${(n / 1_000_000).toFixed(1)}M`
}

/** "db-pool-exhaustion" -> "Db pool exhaustion" */
export const humanize = (id: string | undefined): string =>
  id ? id.replace(/[-_]/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : '—'

export function relTime(iso: string | undefined): string {
  if (!iso) return '—'
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return '—'
  const s = Math.max(0, Math.round((Date.now() - then) / 1000))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  return `${Math.round(s / 86400)}d ago`
}

export const delta = (a: number, b: number): number => (b === 0 ? 0 : (a - b) / b)

/** Signed percentage string, e.g. "-57.8%" */
export function signedPct(ratio: number, digits = 1): string {
  const v = ratio * 100
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}%`
}

export const SOURCE_LABEL: Record<string, string> = {
  memory: 'Hindsight memory',
  transfer: 'Cross-service transfer',
  model: 'LLM reasoning',
  policy: 'Policy',
  offline: 'Heuristic',
  fallback: 'Local fallback',
}

export const SOURCE_TONE: Record<string, 'ok' | 'brand' | 'info' | 'warn' | 'muted'> = {
  memory: 'ok',
  transfer: 'brand',
  model: 'info',
  policy: 'warn',
  offline: 'muted',
  fallback: 'warn',
}
