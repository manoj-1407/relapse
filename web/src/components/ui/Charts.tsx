import { useMemo, useState } from 'react'
import { cn, mins } from '../../lib/format'
import type { SeriesPoint } from '../../lib/types'

/* ── Sparkline ─────────────────────────────────────────────────────────────── */
export function Sparkline({
  values,
  tone = 'brand',
  height = 34,
  className,
}: {
  values: number[]
  tone?: 'brand' | 'ok' | 'bad' | 'warn'
  height?: number
  className?: string
}) {
  const color =
    tone === 'ok' ? 'var(--ok)' : tone === 'bad' ? 'var(--bad)' : tone === 'warn' ? 'var(--warn)' : 'var(--brand-2)'
  const { d, area } = useMemo(() => {
    if (values.length < 2) return { d: '', area: '' }
    const min = Math.min(...values)
    const max = Math.max(...values)
    const span = max - min || 1
    const pts = values.map((v, i) => {
      const x = (i / (values.length - 1)) * 100
      const y = 100 - ((v - min) / span) * 88 - 6
      return [x, y] as const
    })
    const line = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`).join(' ')
    return { d: line, area: `${line} L100,100 L0,100 Z` }
  }, [values])

  const gid = `spark-${tone}`
  return (
    <svg className={cn('w-full', className)} height={height} viewBox="0 0 100 100" preserveAspectRatio="none">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.35" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {area && <path d={area} fill={`url(#${gid})`} />}
      {d && <path d={d} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />}
    </svg>
  )
}

/* ── Donut ─────────────────────────────────────────────────────────────────── */
export function Donut({
  value,
  size = 92,
  stroke = 9,
  tone = 'brand',
  label,
  sub,
}: {
  value: number
  size?: number
  stroke?: number
  tone?: 'brand' | 'ok' | 'bad' | 'warn'
  label?: string
  sub?: string
}) {
  const color =
    tone === 'ok' ? 'var(--ok)' : tone === 'bad' ? 'var(--bad)' : tone === 'warn' ? 'var(--warn)' : 'var(--brand-2)'
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const pctVal = Math.max(0, Math.min(1, value))
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--stroke-2)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pctVal)}
          style={{ transition: 'stroke-dashoffset .9s cubic-bezier(.16,1,.3,1)' }}
        />
      </svg>
      <div className="absolute text-center leading-none">
        <div className="num text-[19px] font-semibold" style={{ color }}>
          {label ?? `${Math.round(pctVal * 100)}%`}
        </div>
        {sub && <div className="mt-1 text-[10px] text-faint">{sub}</div>}
      </div>
    </div>
  )
}

/* ── Verdict strip (per-incident outcome heat strip) ───────────────────────── */
export function VerdictStrip({
  points,
  className,
  onHover,
  active,
}: {
  points: SeriesPoint[]
  className?: string
  onHover?: (index: number | null) => void
  active?: number | null
}) {
  return (
    <div className={cn('flex flex-wrap gap-[3px]', className)} onMouseLeave={() => onHover?.(null)}>
      {points.map((p, i) => {
        const tone = p.ok ? 'var(--ok)' : p.paged ? 'var(--warn)' : 'var(--bad)'
        const isActive = active === i
        return (
          <button
            key={p.index}
            type="button"
            title={`#${p.index} · ${p.ok ? 'resolved' : p.paged ? 'paged' : 'failed'} · ${mins(p.mttrMin)}`}
            onMouseEnter={() => onHover?.(i)}
            className="h-5 w-5 rounded-[5px] transition-transform duration-150 hover:scale-110"
            style={{
              background: tone,
              opacity: active === null || active === undefined || isActive ? 1 : 0.35,
              boxShadow: isActive ? `0 0 0 2px var(--bg-0), 0 0 0 3.5px ${tone}` : 'none',
              transform: isActive ? 'scale(1.18)' : undefined,
            }}
          />
        )
      })}
    </div>
  )
}

/* ── Line chart (multi-series, hover crosshair) ────────────────────────────── */
export interface LineSeries {
  name: string
  color: string
  values: number[]
  dashed?: boolean
  area?: boolean
}

export function LineChart({
  series,
  labels,
  height = 216,
  yFormat = (v: number) => String(Math.round(v)),
  className,
  yMin,
  yMax,
}: {
  series: LineSeries[]
  labels: string[]
  height?: number
  yFormat?: (v: number) => string
  className?: string
  yMin?: number
  yMax?: number
}) {
  const [hover, setHover] = useState<number | null>(null)

  const { lo, hi, count } = useMemo(() => {
    const all = series.flatMap((s) => s.values).filter((v) => Number.isFinite(v))
    const min = yMin ?? (all.length ? Math.min(...all) : 0)
    const max = yMax ?? (all.length ? Math.max(...all) : 1)
    const padded = min === max ? max + 1 : min - (max - min) * 0.12
    return { lo: yMin ?? padded, hi: max, count: Math.max(...series.map((s) => s.values.length), 1) }
  }, [series, yMin, yMax])

  const span = hi - lo || 1
  const xAt = (i: number) => (i / Math.max(1, count - 1)) * 100
  const yAt = (v: number) => 100 - ((v - lo) / span) * 100
  const path = (values: number[]) =>
    values.map((v, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(2)},${yAt(v).toFixed(2)}`).join(' ')

  const gridLines = [0, 0.25, 0.5, 0.75, 1].map((f) => lo + span * f)

  return (
    <div className={cn('relative select-none', className)}>
      {/* Y axis */}
      <div className="pointer-events-none absolute inset-y-0 left-0 flex w-[46px] flex-col justify-between pr-2 text-right">
        {[...gridLines].reverse().map((g, i) => (
          <span key={i} className="num text-[10px] text-faint">
            {yFormat(g)}
          </span>
        ))}
      </div>

      <div className="relative ml-[46px]" style={{ height }}>
        {/* grid */}
        <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
          {gridLines.map((_, i) => (
            <div key={i} className="h-px w-full bg-[var(--stroke)]" />
          ))}
        </div>

        <svg
          className="absolute inset-0 h-full w-full overflow-visible"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            const rel = (e.clientX - r.left) / r.width
            setHover(Math.max(0, Math.min(count - 1, Math.round(rel * (count - 1)))))
          }}
          onMouseLeave={() => setHover(null)}
        >
          <defs>
            {series.map((s, i) => (
              <linearGradient key={s.name} id={`lc-${i}-${s.name.replace(/\W/g, '')}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity="0.28" />
                <stop offset="100%" stopColor={s.color} stopOpacity="0" />
              </linearGradient>
            ))}
          </defs>
          {series.map((s, i) =>
            s.area && s.values.length > 1 ? (
              <path key={`a-${s.name}`} d={`${path(s.values)} L100,100 L0,100 Z`} fill={`url(#lc-${i}-${s.name.replace(/\W/g, '')})`} />
            ) : null,
          )}
          {series.map((s) => (
            <path
              key={s.name}
              d={path(s.values)}
              fill="none"
              stroke={s.color}
              strokeWidth="2.2"
              strokeDasharray={s.dashed ? '5 5' : undefined}
              vectorEffect="non-scaling-stroke"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
          {hover !== null && <line x1={xAt(hover)} y1="0" x2={xAt(hover)} y2="100" stroke="var(--stroke-3)" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
        </svg>

        {/* X labels */}
        <div className="pointer-events-none absolute -bottom-6 left-0 flex w-full justify-between">
          {labels.map((l, i) => (
            <span key={i} className="num text-[10px] text-faint">
              {l}
            </span>
          ))}
        </div>

        {/* Tooltip */}
        {hover !== null && (
          <div
            className="pointer-events-none absolute z-20 -translate-x-1/2 rounded-xl border border-[var(--stroke-2)] bg-[var(--bg-2)] px-3 py-2 shadow-lg"
            style={{ left: `${xAt(hover)}%`, top: 6 }}
          >
            <div className="num mb-1 text-[10.5px] font-semibold text-dim">{labels[hover] ?? `#${hover + 1}`}</div>
            {series.map((s) => (
              <div key={s.name} className="flex items-center gap-2 text-[11.5px]">
                <i className="h-2 w-2 rounded-full" style={{ background: s.color }} />
                <span className="text-dim">{s.name}</span>
                <span className="num ml-auto font-semibold">{yFormat(s.values[hover] ?? 0)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/* ── Legend ────────────────────────────────────────────────────────────────── */
export function Legend({ items, className }: { items: { name: string; color: string; dashed?: boolean }[]; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-1.5', className)}>
      {items.map((it) => (
        <span key={it.name} className="flex items-center gap-2 text-[11.5px] text-dim">
          <svg width="16" height="8">
            <line x1="0" y1="4" x2="16" y2="4" stroke={it.color} strokeWidth="2.4" strokeDasharray={it.dashed ? '4 3' : undefined} strokeLinecap="round" />
          </svg>
          {it.name}
        </span>
      ))}
    </div>
  )
}
