import type { ReactNode } from 'react'
import { AlertTriangle, ArrowRight, Check, ExternalLink, Info, ShieldCheck } from 'lucide-react'
import { cn } from '../lib/format'
import { navigate } from '../lib/hooks'
import { Panel, Pill, Reveal, type Tone } from '../components/ui/Primitives'

export interface Action {
  label: string
  to?: string
  onClick?: () => void
  primary?: boolean
}

/** Big page opener used at the top of every content page. */
export function PageHero({
  eyebrow,
  title,
  lead,
  actions,
  meta,
}: {
  eyebrow: string
  title: ReactNode
  lead: ReactNode
  actions?: Action[]
  meta?: ReactNode
}) {
  return (
    <section className="relative overflow-hidden border-b border-[var(--stroke)] py-16 sm:py-20">
      <div
        className="pointer-events-none absolute left-1/2 top-0 h-[420px] w-[900px] -translate-x-1/2 opacity-30 blur-3xl"
        style={{ background: 'radial-gradient(ellipse, color-mix(in oklab, var(--brand-2) 22%, transparent), transparent 68%)' }}
      />
      <div className="wrap relative">
        <Reveal>
          <div className="eyebrow">{eyebrow}</div>
          <h1 className="balance mt-4 max-w-[20ch] text-[clamp(34px,5vw,58px)] font-semibold leading-[1.02] tracking-[-0.045em]">
            {title}
          </h1>
          <p className="balance mt-6 max-w-[68ch] text-[15.5px] leading-[1.85] text-muted">{lead}</p>
          {actions && (
            <div className="mt-8 flex flex-wrap items-center gap-3">
              {actions.map((a) => (
                <ActionButton key={a.label} action={a} />
              ))}
            </div>
          )}
          {meta && <div className="mt-8">{meta}</div>}
        </Reveal>
      </div>
    </section>
  )
}

function ActionButton({ action }: { action: Action }) {
  const onClick = action.onClick ?? (action.to ? () => navigate(action.to as string) : undefined)
  const external = action.to ? /^https?:\/\//.test(action.to) : false
  const className = cn('btn', action.primary !== false && 'btn-primary')
  if (external) {
    return (
      <a className={className} href={action.to} target="_blank" rel="noreferrer">
        {action.label} <ExternalLink size={14} />
      </a>
    )
  }
  return (
    <button type="button" className={className} onClick={onClick}>
      {action.label} <ArrowRight size={14} />
    </button>
  )
}

/** A content section with centered heading and an optional lead paragraph. */
export function Band({
  id,
  eyebrow,
  title,
  lead,
  children,
  align = 'center',
}: {
  id?: string
  eyebrow?: string
  title?: ReactNode
  lead?: ReactNode
  children: ReactNode
  align?: 'center' | 'left'
}) {
  return (
    <section id={id} className="py-16 sm:py-20">
      <div className="wrap">
        {(eyebrow || title || lead) && (
          <Reveal>
            <div className={align === 'center' ? 'mx-auto max-w-[74ch] text-center' : 'max-w-[74ch]'}>
              {eyebrow && <div className="eyebrow">{eyebrow}</div>}
              {title && <h2 className="balance mt-3 text-[clamp(24px,3.2vw,38px)] font-semibold leading-tight">{title}</h2>}
              {lead && <p className={cn('balance mt-4 text-[14.5px] leading-relaxed text-muted', align === 'center' && 'mx-auto max-w-[62ch]')}>{lead}</p>}
            </div>
          </Reveal>
        )}
        <div className="mt-10">{children}</div>
      </div>
    </section>
  )
}

export interface Feature {
  icon?: ReactNode
  title: string
  body: string
}

export function FeatureGrid({ items }: { items: Feature[] }) {
  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
      {items.map((item, index) => (
        <Reveal key={item.title} delay={index * 55}>
          <Panel className="h-full" bodyClassName="px-5 pb-5 pt-4" icon={item.icon} title={item.title}>
            <p className="text-[13px] leading-relaxed text-muted">{item.body}</p>
          </Panel>
        </Reveal>
      ))}
    </div>
  )
}

export interface Step {
  n: string
  icon?: ReactNode
  title: string
  body: string
}

export function Steps({ items, columns = 4 }: { items: Step[]; columns?: 2 | 3 | 4 }) {
  const cols = { 2: 'md:grid-cols-2', 3: 'md:grid-cols-3', 4: 'md:grid-cols-2 xl:grid-cols-4' }[columns]
  return (
    <div className={cn('grid gap-4', cols)}>
      {items.map((s, i) => (
        <Reveal key={s.n} delay={i * 70}>
          <Panel className="h-full" bodyClassName="px-5 pb-5 pt-4">
            <div className="flex items-center justify-between">
              <span className="grid h-9 w-9 place-items-center rounded-[11px] border border-[var(--stroke-2)] bg-[var(--panel-2)] text-[var(--brand-2)]">
                {s.icon}
              </span>
              <span className="num text-[26px] font-semibold leading-none text-[var(--stroke-3)]">{s.n}</span>
            </div>
            <h3 className="mt-4 text-[15px] font-semibold">{s.title}</h3>
            <p className="mt-2 text-[12.5px] leading-relaxed text-muted">{s.body}</p>
          </Panel>
        </Reveal>
      ))}
    </div>
  )
}

export function Split({
  eyebrow,
  title,
  body,
  bullets,
  aside,
  reverse = false,
}: {
  eyebrow?: string
  title: ReactNode
  body: ReactNode
  bullets?: string[]
  aside?: ReactNode
  reverse?: boolean
}) {
  return (
    <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
      <Reveal className={reverse ? 'lg:order-2' : undefined}>
        <div>
          {eyebrow && <div className="eyebrow">{eyebrow}</div>}
          <h2 className="balance mt-3 text-[clamp(24px,3.2vw,36px)] font-semibold leading-tight">{title}</h2>
          <p className="mt-4 max-w-[58ch] text-[14px] leading-[1.85] text-muted">{body}</p>
          {bullets && (
            <ul className="mt-6 space-y-3">
              {bullets.map((b) => (
                <li key={b} className="flex items-start gap-3 text-[13px] text-muted">
                  <Check size={16} className="mt-0.5 shrink-0 text-[var(--ok)]" />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Reveal>
      {aside && (
        <Reveal delay={90} className={reverse ? 'lg:order-1' : undefined}>
          {aside}
        </Reveal>
      )}
    </div>
  )
}

export function CardGrid({ items }: { items: { icon?: ReactNode; label?: string; title: string; body: string; tags?: string[] }[] }) {
  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
      {items.map((item, index) => (
        <Reveal key={item.title} delay={index * 55}>
          <article className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-[var(--stroke-2)] bg-[var(--panel)] p-5 transition-all duration-300 hover:-translate-y-1 hover:border-[color-mix(in_oklab,var(--brand-2)_45%,var(--stroke-2))] hover:bg-[var(--panel-2)] hover:shadow-[var(--shadow-lg)]">
            <div className="pointer-events-none absolute -right-12 -top-12 h-32 w-32 rounded-full bg-[var(--brand-bg)] opacity-0 blur-2xl transition-opacity duration-300 group-hover:opacity-100" />
            <div className="relative flex items-center justify-between">
              {item.icon && (
                <span className="grid h-10 w-10 place-items-center rounded-xl border border-[var(--stroke-2)] bg-[var(--panel-2)] text-[var(--brand-2)]">
                  {item.icon}
                </span>
              )}
              <span className="num text-[10px] text-faint">0{index + 1}</span>
            </div>
            {item.label && <div className="relative mt-5 text-[10px] font-semibold uppercase tracking-[.16em] text-[var(--brand-2)]">{item.label}</div>}
            <h3 className="relative mt-2 text-[17px] font-semibold leading-snug">{item.title}</h3>
            <p className="relative mt-3 flex-1 text-[12.5px] leading-[1.8] text-muted">{item.body}</p>
            {item.tags && (
              <div className="relative mt-5 flex flex-wrap gap-1.5">
                {item.tags.map((tag) => (
                  <span key={tag} className="rounded-full border border-[var(--stroke)] bg-[var(--panel-2)] px-2.5 py-1 text-[10px] text-dim">{tag}</span>
                ))}
              </div>
            )}
          </article>
        </Reveal>
      ))}
    </div>
  )
}

export function FaqList({ items }: { items: { q: string; a: ReactNode }[] }) {
  return (
    <div className="mx-auto max-w-[80ch] divide-y divide-[var(--stroke)] overflow-hidden rounded-2xl border border-[var(--stroke)] bg-[var(--panel)]">
      {items.map((item) => (
        <details key={item.q} className="group px-5 py-4">
          <summary className="flex cursor-pointer items-center justify-between gap-4 text-[14px] font-semibold marker:content-none">
            {item.q}
            <ArrowRight size={15} className="shrink-0 text-faint transition-transform group-open:rotate-90" />
          </summary>
          <div className="mt-3 text-[13px] leading-relaxed text-muted">{item.a}</div>
        </details>
      ))}
    </div>
  )
}

export function DataTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="scroll-x rounded-2xl border border-[var(--stroke)] bg-[var(--panel)]">
      <table className="w-full min-w-[560px] border-collapse text-left text-[13px]">
        <thead>
          <tr className="border-b border-[var(--stroke)]">
            {head.map((h) => (
              <th key={h} className="px-4 py-3 text-[10.5px] font-bold uppercase tracking-[.14em] text-faint">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-[var(--stroke)] last:border-0">
              {row.map((cell, j) => (
                <td key={j} className={cn('px-4 py-3 align-top leading-relaxed', j === 0 ? 'font-medium text-[var(--fg)]' : 'text-muted')}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function StatBand({ items }: { items: { value: string; label: string }[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((item, i) => (
        <Reveal key={item.label} delay={i * 60}>
          <div className="rounded-2xl border border-[var(--stroke)] bg-[var(--panel)] p-5">
            <div className="num text-[28px] font-semibold leading-none gradient-text">{item.value}</div>
            <div className="mt-2 text-[12px] text-muted">{item.label}</div>
          </div>
        </Reveal>
      ))}
    </div>
  )
}

export function Callout({
  tone = 'info',
  title,
  children,
}: {
  tone?: 'info' | 'warn' | 'ok' | 'brand'
  title?: ReactNode
  children: ReactNode
}) {
  const map: Record<string, { icon: ReactNode; cls: string }> = {
    info: { icon: <Info size={16} />, cls: 'border-[color-mix(in_oklab,var(--info)_28%,var(--stroke))] bg-[var(--info-bg)] text-[var(--info)]' },
    warn: { icon: <AlertTriangle size={16} />, cls: 'border-[color-mix(in_oklab,var(--warn)_28%,var(--stroke))] bg-[var(--warn-bg)] text-[var(--warn)]' },
    ok: { icon: <ShieldCheck size={16} />, cls: 'border-[color-mix(in_oklab,var(--ok)_28%,var(--stroke))] bg-[var(--ok-bg)] text-[var(--ok)]' },
    brand: { icon: <ShieldCheck size={16} />, cls: 'border-[color-mix(in_oklab,var(--brand-2)_30%,var(--stroke))] bg-[var(--brand-bg)] text-[var(--brand-2)]' },
  }
  const conf = map[tone]
  return (
    <div className={cn('rounded-2xl border px-5 py-4', conf.cls)}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 shrink-0">{conf.icon}</span>
        <div className="text-[12.5px] leading-relaxed text-muted">
          {title && <div className="text-[13px] font-semibold text-[var(--fg)]">{title}</div>}
          <div className={title ? 'mt-1' : undefined}>{children}</div>
        </div>
      </div>
    </div>
  )
}

export function CtaBand({
  title,
  body,
  primary,
  secondary,
}: {
  title: ReactNode
  body: ReactNode
  primary: Action
  secondary?: Action
}) {
  return (
    <section className="py-16 sm:py-20">
      <div className="wrap">
        <Reveal>
          <div className="glass-2 noise relative overflow-hidden px-8 py-14 text-center" style={{ borderRadius: 26 }}>
            <div className="pointer-events-none absolute inset-0 opacity-70" style={{ background: 'radial-gradient(60% 120% at 50% 0%, color-mix(in oklab, var(--brand-2) 20%, transparent), transparent 70%)' }} />
            <div className="relative">
              <h2 className="balance mx-auto max-w-[26ch] text-[clamp(24px,3.4vw,40px)] font-semibold leading-tight">{title}</h2>
              <p className="mx-auto mt-4 max-w-[58ch] text-[14px] leading-relaxed text-muted">{body}</p>
              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <ActionButton action={primary} />
                {secondary && <ActionButton action={{ ...secondary, primary: false }} />}
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  )
}

export function LogoRow({ items }: { items: { name: string; note?: string; tone?: Tone }[] }) {
  return (
    <div className="flex flex-wrap gap-2.5">
      {items.map((item) => (
        <span key={item.name} className="flex items-center gap-2 rounded-xl border border-[var(--stroke)] bg-[var(--panel)] px-3.5 py-2.5 text-[12.5px]">
          <Pill tone={item.tone ?? 'muted'} dot>{item.name}</Pill>
          {item.note && <span className="text-faint">{item.note}</span>}
        </span>
      ))}
    </div>
  )
}

export function CodeBlock({ children }: { children: string }) {
  return (
    <pre className="mono overflow-x-auto rounded-[12px] border border-[var(--stroke)] bg-[color-mix(in_oklab,var(--bg-0)_60%,transparent)] p-4 text-[11.5px] leading-relaxed text-[var(--fg-2)]">
      {children}
    </pre>
  )
}

export function Prose({ children }: { children: ReactNode }) {
  return <div className="mx-auto max-w-[78ch] space-y-4 text-[13.5px] leading-[1.9] text-muted">{children}</div>
}
