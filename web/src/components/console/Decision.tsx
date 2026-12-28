import {
  Ban,
  Brain,
  CheckCheck,
  Clock3,
  Cpu,
  Eye,
  History,
  Info,
  Link2,
  ListTree,
  MessageSquareText,
  ShieldAlert,
  Sparkles,
  Wand2,
} from 'lucide-react'
import { cn, humanize, mins, SOURCE_LABEL } from '../../lib/format'
import type { IncidentResult, TraceStep } from '../../lib/types'
import { Meter, Pill, Tooltip, type Tone } from '../ui/Primitives'
import { toast } from '../ui/Toast'

const sourceTone: Record<string, Tone> = {
  memory: 'ok',
  transfer: 'brand',
  model: 'info',
  policy: 'warn',
  offline: 'muted',
  fallback: 'warn',
}

const stepIcon: Record<TraceStep['kind'], React.ReactNode> = {
  recall: <History size={13} />,
  policy: <ShieldAlert size={13} />,
  model: <Cpu size={13} />,
  guard: <Ban size={13} />,
  memo: <MessageSquareText size={13} />,
}

const stepTone: Record<TraceStep['kind'], string> = {
  recall: 'var(--info)',
  policy: 'var(--warn)',
  model: 'var(--brand-2)',
  guard: 'var(--bad)',
  memo: 'var(--ok)',
}

export function DecisionCard({
  result,
  mode,
  labelOf,
}: {
  result: IncidentResult
  mode: 'off' | 'on'
  labelOf: (id: string) => string
}) {
  const d = result.decision
  const good = result.ok
  const tone: Tone = result.paged ? 'warn' : good ? 'ok' : 'bad'

  /**
   * Copy a read-only link to this trace. It encodes the incident spec, not the
   * decision itself: reopening the link re-renders the matching trace from the
   * caller's own sandbox memory, so nothing from this visitor leaks across.
   */
  const share = async () => {
    const spec = `${d.incident.serviceId}~${d.incident.signatureId}~${d.incident.version}`
    const url = `${window.location.origin}/console?incident=${encodeURIComponent(spec)}`
    try {
      await navigator.clipboard.writeText(url)
      toast('Share link copied', { detail: `${d.incident.serviceId} · ${d.incident.signatureId} · ${d.incident.version}` })
    } catch {
      window.prompt('Copy this read-only decision-trace link', url)
    }
  }

  return (
    <div
      className={cn('glass flex flex-col overflow-hidden', mode === 'on' && 'ring-1')}
      style={mode === 'on' ? { boxShadow: '0 0 0 1px color-mix(in oklab, var(--ok) 26%, transparent), var(--shadow-lg)' } : undefined}
    >
      {/* Header */}
      <div className="flex items-center gap-3 border-b border-[var(--stroke)] px-5 py-3.5">
        <span
          className="grid h-8 w-8 place-items-center rounded-[10px] border border-[var(--stroke-2)]"
          style={{ background: mode === 'on' ? 'var(--ok-bg)' : 'var(--bad-bg)', color: mode === 'on' ? 'var(--ok)' : 'var(--bad)' }}
        >
          {mode === 'on' ? <Brain size={15} /> : <Cpu size={15} />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-semibold">{mode === 'on' ? 'Relapse · with memory' : 'Stateless agent'}</div>
          <div className="text-[11px] text-faint">{mode === 'on' ? 'Hindsight recall before deciding' : 'No memory of prior incidents'}</div>
        </div>
        <Pill tone={tone} dot>
          {result.paged ? 'Escalated' : good ? 'Fixed' : 'Wrong fix'}
        </Pill>
        <button
          type="button"
          onClick={() => void share()}
          title="Copy a read-only link to this decision trace"
          className="flex flex-none items-center gap-1.5 rounded-lg border border-[var(--stroke-2)] bg-[var(--panel-2)] px-2.5 py-1.5 text-[11px] text-muted transition-colors hover:text-[var(--fg)]"
        >
          <Link2 size={12} aria-hidden="true" />
          <span className="hidden sm:inline">Share</span>
          <span className="sr-only">Copy a read-only link to this decision trace</span>
        </button>
      </div>

      <div className="flex flex-col gap-4 p-5">
        {/* Chosen action */}
        <div className="rounded-[14px] border border-[var(--stroke)] bg-[color-mix(in_oklab,var(--bg-0)_45%,transparent)] p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] uppercase tracking-wider text-faint">Chosen action</span>
            <Pill tone={sourceTone[d.source] ?? 'muted'}>{SOURCE_LABEL[d.source] ?? d.source}</Pill>
            {d.memoryUsed && (
              <Pill tone="ok">
                <Sparkles size={11} /> memory hit
              </Pill>
            )}
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className={cn('num text-[19px] font-semibold', good ? 'text-[var(--ok)]' : 'text-[var(--bad)]')}>
              {labelOf(d.action)}
            </span>
            <span className="num text-[11.5px] text-faint">{d.action}</span>
          </div>
          <p className="mt-2 text-[12.5px] leading-relaxed text-muted">{d.reason}</p>
        </div>

        {/* Ground truth */}
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <span className="flex items-center gap-1.5 text-faint">
            <Eye size={12} /> Actual fix in the simulation
          </span>
          {result.truth.length ? (
            result.truth.map((t) => (
              <Pill key={t} tone={t === d.action ? 'ok' : 'muted'}>
                {labelOf(t)}
              </Pill>
            ))
          ) : (
            <span className="text-dim">—</span>
          )}
        </div>

        {/* Memory sets */}
        <MemorySets banned={d.banned} proven={d.proven} stale={d.stale} transfer={d.transfer} />

        {/* Recalled memories */}
        {d.recalled.length > 0 && (
          <div>
            <div className="mb-2 flex items-center gap-2 text-[11px] uppercase tracking-wider text-faint">
              <History size={12} /> Recalled from Hindsight · {d.recalled.length}
            </div>
            <div className="flex max-h-[168px] flex-col gap-1.5 overflow-y-auto pr-1">
              {d.recalled.map((m, i) => (
                <div key={i} className="flex items-start gap-2 rounded-[10px] border border-[var(--stroke)] bg-[var(--panel)] px-3 py-2">
                  <span
                    className="mt-[3px] h-1.5 w-1.5 flex-none rounded-full"
                    style={{ background: m.outcome === 'worked' ? 'var(--ok)' : m.outcome === 'failed' ? 'var(--bad)' : 'var(--fg-4)' }}
                  />
                  <span className="text-[11.5px] leading-snug text-muted">{m.text}</span>
                  {m.score !== undefined && <span className="num ml-auto flex-none text-[10px] text-faint">{m.score.toFixed(2)}</span>}
                </div>
              ))}
            </div>
          </div>
        )}

        {d.notes.length > 0 && (
          <div>
            <div className="mb-2 flex items-center gap-2 text-[11px] uppercase tracking-wider text-faint">
              <MessageSquareText size={12} /> Team postmortem notes
            </div>
            {d.notes.map((n, i) => (
              <div key={i} className="rounded-[10px] border border-[color-mix(in_oklab,var(--warn)_30%,transparent)] bg-[var(--warn-bg)] px-3 py-2 text-[11.5px] text-[var(--warn)]">
                {n}
              </div>
            ))}
          </div>
        )}

        {/* Trace */}
        <div>
          <div className="mb-2 flex items-center gap-2 text-[11px] uppercase tracking-wider text-faint">
            <ListTree size={12} /> Reasoning trace
          </div>
          <ol className="relative ml-1.5 flex flex-col gap-2.5 border-l border-[var(--stroke-2)] pl-4">
            {d.trace.map((t, i) => (
              <li key={i} className="relative">
                <span
                  className="absolute -left-[22px] top-[3px] grid h-[18px] w-[18px] place-items-center rounded-full border border-[var(--stroke-2)] bg-[var(--bg-1)]"
                  style={{ color: stepTone[t.kind] }}
                >
                  {stepIcon[t.kind]}
                </span>
                <div className="text-[12px] font-medium leading-snug">{t.step}</div>
                <div className="text-[11.5px] leading-snug text-dim">{t.detail}</div>
              </li>
            ))}
          </ol>
        </div>

        {/* Footer metrics */}
        <div className="mt-auto grid grid-cols-2 gap-3 border-t border-[var(--stroke)] pt-4 sm:grid-cols-4">
          <Mini icon={<Clock3 size={12} />} label="MTTR" value={mins(result.mttrMin)} />
          <Mini icon={<Wand2 size={12} />} label="Tokens" value={d.tokens ? String(d.tokens) : '0'} />
          <Mini icon={<CheckCheck size={12} />} label="Confidence" value={`${Math.round((d.confidence ?? 0) * 100)}%`} />
          <Mini
            icon={<ShieldAlert size={12} />}
            label="Redacted"
            value={d.redactions ? String(d.redactions) : '0'}
          />
        </div>
        {d.confidence !== undefined && <Meter value={d.confidence} tone={good ? 'ok' : 'bad'} height={4} label="Decision confidence" />}
      </div>
    </div>
  )
}

function MemorySets({
  banned,
  proven,
  stale,
  transfer,
}: {
  banned: string[]
  proven: string[]
  stale: string[]
  transfer: string[]
}) {
  if (!banned.length && !proven.length && !stale.length && !transfer.length) {
    return (
      <div className="flex items-center gap-2 rounded-[10px] border border-[var(--stroke)] bg-[var(--panel)] px-3 py-2.5 text-[11.5px] text-dim">
        <Info size={12} /> No prior memory for this service, signature and version — starting from zero.
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-2.5">
      <SetRow
        tone="bad"
        icon={<Ban size={12} />}
        title="Forbidden — already failed here"
        items={banned}
        explain="The agent is hard-blocked from choosing these again."
      />
      <SetRow
        tone="ok"
        icon={<CheckCheck size={12} />}
        title="Proven — worked on this version"
        items={proven}
        explain="Reused directly, with no model call and zero token spend."
      />
      <SetRow
        tone="warn"
        icon={<History size={12} />}
        title="Stale — worked on older versions only"
        items={stale}
        explain="Treated with suspicion; a version bump can invalidate a fix."
      />
      <SetRow
        tone="brand"
        icon={<Sparkles size={12} />}
        title="Transferred from other services"
        items={transfer}
        explain="Solved on this signature + version elsewhere in the fleet."
      />
    </div>
  )
}

function SetRow({
  tone,
  icon,
  title,
  items,
  explain,
}: {
  tone: Tone
  icon: React.ReactNode
  title: string
  items: string[]
  explain: string
}) {
  if (!items.length) return null
  const color =
    tone === 'ok' ? 'var(--ok)' : tone === 'bad' ? 'var(--bad)' : tone === 'warn' ? 'var(--warn)' : 'var(--brand-2)'
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Tooltip label={explain}>
        <span className="flex items-center gap-1.5 text-[11.5px] font-medium" style={{ color }}>
          {icon} {title}
        </span>
      </Tooltip>
      <div className="flex flex-wrap gap-1.5">
        {items.map((a) => (
          <Pill key={a} tone="muted" className="num text-[10.5px]">
            {humanize(a)}
          </Pill>
        ))}
      </div>
    </div>
  )
}

function Mini({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div>
      <div className="flex items-center gap-1.5 text-[10.5px] uppercase tracking-wider text-faint">
        {icon} {label}
      </div>
      <div className="num mt-1 text-[15px] font-semibold">{value}</div>
    </div>
  )
}
