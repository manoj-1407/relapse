import type { CSSProperties, ReactNode } from 'react'
import { cn } from '../../lib/format'
import { useReveal } from '../../lib/hooks'

/* ── Reveal ────────────────────────────────────────────────────────────────── */
export function Reveal({
  children,
  delay = 0,
  className,
  style,
}: {
  children: ReactNode
  delay?: number
  className?: string
  style?: CSSProperties
}) {
  const { ref, shown } = useReveal()
  return (
    <div
      ref={ref}
      className={className}
      style={{
        opacity: shown ? 1 : 0,
        transform: shown ? 'none' : 'translateY(20px)',
        transition: `opacity .75s cubic-bezier(.16,1,.3,1) ${delay}ms, transform .75s cubic-bezier(.16,1,.3,1) ${delay}ms`,
        ...style,
      }}
    >
      {children}
    </div>
  )
}

/* ── Panel ─────────────────────────────────────────────────────────────────── */
export function Panel({
  title,
  subtitle,
  icon,
  actions,
  children,
  className,
  bodyClassName,
  glass = 'glass',
  beam = false,
}: {
  title?: ReactNode
  subtitle?: ReactNode
  icon?: ReactNode
  actions?: ReactNode
  children?: ReactNode
  className?: string
  bodyClassName?: string
  glass?: 'glass' | 'glass-2' | 'none'
  beam?: boolean
}) {
  return (
    <section className={cn(glass === 'none' ? '' : glass, beam && 'beam', 'flex flex-col', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-start gap-x-3 gap-y-2 px-5 pt-4 pb-3">
          {icon && (
            <span className="mt-0.5 grid h-8 w-8 flex-none place-items-center rounded-[10px] border border-[var(--stroke-2)] bg-[var(--panel-2)] text-[var(--brand-2)]">
              {icon}
            </span>
          )}
          <div className="min-w-0 flex-1">
            {title && <h3 className="truncate text-[15px] font-semibold">{title}</h3>}
            {subtitle && <p className="mt-0.5 text-[12.5px] leading-snug text-dim">{subtitle}</p>}
          </div>
          {actions && <div className="flex max-w-full flex-none flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cn('min-h-0 flex-1', bodyClassName ?? 'px-5 pb-5')}>{children}</div>
    </section>
  )
}

/* ── Pill ──────────────────────────────────────────────────────────────────── */
export type Tone = 'ok' | 'bad' | 'warn' | 'info' | 'brand' | 'muted'

const toneClass: Record<Tone, string> = {
  ok: 'pill-ok',
  bad: 'pill-bad',
  warn: 'pill-warn',
  info: 'pill-info',
  brand: 'pill-brand',
  muted: '',
}

export function Pill({
  tone = 'muted',
  children,
  dot = false,
  live = false,
  className,
  title,
}: {
  tone?: Tone
  children: ReactNode
  dot?: boolean
  live?: boolean
  className?: string
  title?: string
}) {
  return (
    <span className={cn('pill', toneClass[tone], className)} title={title}>
      {dot && <i className={cn('dot', live && 'live-dot')} />}
      {children}
    </span>
  )
}

/* ── Stat ──────────────────────────────────────────────────────────────────── */
export function Stat({
  value,
  label,
  hint,
  tone = 'default',
  icon,
  className,
}: {
  value: ReactNode
  label: ReactNode
  hint?: ReactNode
  tone?: 'default' | 'ok' | 'bad' | 'warn' | 'brand'
  icon?: ReactNode
  className?: string
}) {
  const color =
    tone === 'ok'
      ? 'var(--ok)'
      : tone === 'bad'
        ? 'var(--bad)'
        : tone === 'warn'
          ? 'var(--warn)'
          : tone === 'brand'
            ? 'var(--brand-2)'
            : 'var(--fg)'
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <div className="flex items-center gap-2">
        {icon && <span style={{ color }}>{icon}</span>}
        <div className="num text-[30px] font-semibold leading-none" style={{ color }}>
          {value}
        </div>
      </div>
      <div className="text-[12px] font-medium tracking-wide text-muted">{label}</div>
      {hint && <div className="text-[11.5px] text-faint">{hint}</div>}
    </div>
  )
}

/* ── Meter ─────────────────────────────────────────────────────────────────── */
export function Meter({
  value,
  tone = 'brand',
  height = 6,
  label,
  className,
}: {
  value: number
  tone?: Tone
  height?: number
  label?: string
  className?: string
}) {
  const color =
    tone === 'ok'
      ? 'var(--ok)'
      : tone === 'bad'
        ? 'var(--bad)'
        : tone === 'warn'
          ? 'var(--warn)'
          : tone === 'info'
            ? 'var(--info)'
            : 'linear-gradient(90deg, var(--brand-1), var(--brand-2))'
  return (
    <div
      className={cn('w-full overflow-hidden rounded-full bg-[var(--panel-2)]', className)}
      style={{ height }}
      role="progressbar"
      aria-label={label ?? 'Progress'}
      aria-valuenow={Math.round(value * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className="h-full rounded-full transition-[width] duration-700 ease-out"
        style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%`, background: color }}
      />
    </div>
  )
}

/* ── Segmented ─────────────────────────────────────────────────────────────── */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
  className,
}: {
  options: { value: T; label: ReactNode; title?: string }[]
  value: T
  onChange: (v: T) => void
  size?: 'sm' | 'md'
  className?: string
}) {
  return (
    <div className={cn('seg', size === 'sm' && 'text-[11.5px]', className)} role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          data-active={o.value === value}
          title={o.title}
          className="seg-item"
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/* ── Tooltip (CSS only) ────────────────────────────────────────────────────── */
export function Tooltip({
  label,
  children,
  side = 'top',
}: {
  label: ReactNode
  children: ReactNode
  side?: 'top' | 'bottom'
}) {
  return (
    <span className="group/tt relative inline-flex">
      {children}
      <span
        role="tooltip"
        className={cn(
          'pointer-events-none absolute left-1/2 z-50 w-max max-w-[260px] -translate-x-1/2 rounded-lg border border-[var(--stroke-2)] bg-[var(--bg-2)] px-2.5 py-1.5 text-[11.5px] font-medium leading-snug text-[var(--fg)] opacity-0 shadow-lg transition-opacity duration-150 group-hover/tt:opacity-100',
          side === 'top' ? 'bottom-[calc(100%+7px)]' : 'top-[calc(100%+7px)]',
        )}
      >
        {label}
      </span>
    </span>
  )
}

/* ── KeyValue row ──────────────────────────────────────────────────────────── */
export function KV({ k, children }: { k: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5">
      <span className="text-[12px] text-dim">{k}</span>
      <span className="text-right text-[12.5px] font-medium">{children}</span>
    </div>
  )
}
