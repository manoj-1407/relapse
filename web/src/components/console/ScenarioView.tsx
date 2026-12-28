import { useMemo, useState } from 'react'
import { Activity, Brain, ChevronRight, CircleCheck, CircleX, PhoneCall, Repeat, TrendingDown, Zap } from 'lucide-react'
import { useApp } from '../../lib/app-context'
import { compact, mins, num, pct, signedPct } from '../../lib/format'
import type { ScenarioRun } from '../../lib/types'
import { Legend, LineChart, VerdictStrip } from '../ui/Charts'
import { Meter, Panel, Pill, Stat } from '../ui/Primitives'
import { cn } from '../../lib/format'

export function ScenarioView({ run, detailed = false }: { run: ScenarioRun; detailed?: boolean }) {
  const { catalog } = useApp()
  const [hover, setHover] = useState<number | null>(null)

  const labelOf = useMemo(() => {
    const map = new Map<string, string>()
    catalog?.actions.forEach((a) => map.set(a.id, a.label))
    return (id: string) => map.get(id) ?? id
  }, [catalog])

  const { off, on } = run
  const mttrCut = off.metrics.mttrMin ? 1 - on.metrics.mttrMin / off.metrics.mttrMin : 0
  const avgOff = off.metrics.mttrMin / Math.max(1, off.metrics.incidents)
  const avgOn = on.metrics.mttrMin / Math.max(1, on.metrics.incidents)

  const labels = off.series.map((p) => (p.index % 5 === 0 || p.index === 1 ? `#${p.index}` : ''))

  const mttrSeries = [
    {
      name: 'Stateless',
      color: 'var(--bad)',
      values: off.series.map((p) => p.cumulativeMttr / Math.max(1, p.index)),
    },
    {
      name: 'With memory',
      color: 'var(--ok)',
      area: true,
      values: on.series.map((p) => p.cumulativeMttr / Math.max(1, p.index)),
    },
  ]

  const successSeries = [
    { name: 'Stateless', color: 'var(--bad)', values: off.series.map((p) => p.rollingSuccess * 100) },
    { name: 'With memory', color: 'var(--ok)', area: true, values: on.series.map((p) => p.rollingSuccess * 100) },
  ]

  const hovered = hover !== null ? on.results[hover] : null

  return (
    <div className="flex flex-col gap-5">
      {/* Story */}
      <Panel glass="glass-2" className="overflow-hidden">
        <div className="grid gap-6 lg:grid-cols-[1.15fr_1fr]">
          <div>
            <Pill tone="brand" dot>
              Scenario · {on.metrics.incidents} incidents
            </Pill>
            <h2 className="mt-3 text-[26px] font-semibold leading-tight">{run.name}</h2>
            <p className="mt-2.5 max-w-[62ch] text-[13.5px] leading-relaxed text-muted">{run.story}</p>
          </div>
          <div className="grid grid-cols-3 gap-3 self-center">
            <BigDelta value={signedPct(-mttrCut)} label="MTTR" tone="ok" />
            <BigDelta value={`${on.metrics.ok}/${on.metrics.incidents}`} label="Resolved" tone="brand" />
            <BigDelta value={String(on.metrics.pages)} label="Human pages" tone="warn" />
          </div>
        </div>
      </Panel>

      {/* Side-by-side */}
      <div className="grid gap-5 lg:grid-cols-2">
        <RunCard
          title="Stateless agent"
          subtitle="No memory — every incident is the first one it has ever seen."
          tone="bad"
          metrics={off.metrics}
          avg={avgOff}
          icon={<CircleX size={16} />}
        />
        <RunCard
          title="Relapse · with Hindsight"
          subtitle="Recalls what failed, reuses what worked, transfers knowledge across services."
          tone="ok"
          metrics={on.metrics}
          avg={avgOn}
          icon={<Brain size={16} />}
          highlight
        />
      </div>

      {/* Charts */}
      <div className="grid gap-5 xl:grid-cols-2">
        <Panel
          title="Running average MTTR"
          subtitle="Minutes per incident, averaged over everything resolved so far."
          icon={<TrendingDown size={15} />}
          actions={<Legend items={[{ name: 'Stateless', color: 'var(--bad)' }, { name: 'With memory', color: 'var(--ok)' }]} />}
        >
          <LineChart series={mttrSeries} labels={labels} height={228} yFormat={(v) => `${Math.round(v)}m`} />
          <div className="h-6" />
        </Panel>

        <Panel
          title="Rolling success rate"
          subtitle="Share of the last 5 incidents the agent resolved, 5-incident window."
          icon={<Activity size={15} />}
        >
          <LineChart series={successSeries} labels={labels} height={228} yFormat={(v) => `${Math.round(v)}%`} yMin={0} yMax={100} />
          <div className="h-6" />
        </Panel>
      </div>

      {/* Verdict strips */}
      <Panel
        title="Incident-by-incident"
        subtitle="Green resolved · amber paged a human · red applied a fix that did not work."
        icon={<Zap size={15} />}
      >
        <div className="flex flex-col gap-4">
          <StripRow label="Stateless" tone="#fb7185" points={off.series} />
          <StripRow label="With memory" tone="#34d399" points={on.series} onHover={setHover} active={hover} />
        </div>

        {hovered && (
          <div className="mt-4 grid gap-3 rounded-[14px] border border-[var(--stroke-2)] bg-[var(--panel-2)] p-4 sm:grid-cols-[1.2fr_1fr]">
            <div>
              <div className="flex items-center gap-2">
                <span className="num text-[12px] font-semibold text-dim">Incident #{hovered.index}</span>
                <Pill tone={hovered.ok ? 'ok' : hovered.paged ? 'warn' : 'bad'}>
                  {hovered.ok ? 'Resolved' : hovered.paged ? 'Escalated' : 'Wrong fix'}
                </Pill>
              </div>
              <div className="mt-2 text-[14px] font-semibold">
                {hovered.incident.serviceId} · {hovered.incident.version}
              </div>
              <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{hovered.incident.symptom}</p>
            </div>
            <div className="grid gap-3 self-start">
              <div className="flex items-center gap-2 text-[12.5px]">
                <ChevronRight size={14} className="text-dim" />
                <span className="text-dim">Chose</span>
                <span className="font-semibold">{labelOf(hovered.decision.action)}</span>
                <Pill tone={hovered.decision.source === 'memory' ? 'ok' : hovered.decision.source === 'transfer' ? 'brand' : 'muted'}>
                  {hovered.decision.source}
                </Pill>
              </div>
              <div className="flex items-center gap-2 text-[12.5px]">
                <ChevronRight size={14} className="text-dim" />
                <span className="text-dim">Actual fix</span>
                <span className="font-semibold">{hovered.truth.map(labelOf).join(' / ') || '—'}</span>
              </div>
              <div className="flex items-center gap-2 text-[12.5px]">
                <ChevronRight size={14} className="text-dim" />
                <span className="text-dim">MTTR</span>
                <span className="num font-semibold">{mins(hovered.mttrMin)}</span>
              </div>
            </div>
          </div>
        )}
      </Panel>

      {detailed && <ResultTable run={run} labelOf={labelOf} />}
    </div>
  )
}

function BigDelta({ value, label, tone }: { value: string; label: string; tone: 'ok' | 'brand' | 'warn' }) {
  const color = tone === 'ok' ? 'var(--ok)' : tone === 'brand' ? 'var(--brand-2)' : 'var(--warn)'
  return (
    <div className="rounded-[14px] border border-[var(--stroke)] bg-[var(--panel)] px-3 py-3 text-center">
      <div className="num text-[20px] font-semibold leading-none" style={{ color }}>
        {value}
      </div>
      <div className="mt-1.5 text-[10.5px] font-medium tracking-wide text-faint">{label}</div>
    </div>
  )
}

function RunCard({
  title,
  subtitle,
  tone,
  metrics,
  avg,
  icon,
  highlight,
}: {
  title: string
  subtitle: string
  tone: 'ok' | 'bad'
  metrics: ScenarioRun['on']['metrics']
  avg: number
  icon: React.ReactNode
  highlight?: boolean
}) {
  return (
    <Panel
      glass={highlight ? 'glass-2' : 'glass'}
      beam={highlight}
      title={title}
      subtitle={subtitle}
      icon={icon}
      className={cn(highlight && 'ring-1 ring-[color-mix(in_oklab,var(--ok)_28%,transparent)]')}
    >
      <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3">
        <Stat value={metrics.ok} label="Resolved" tone="default" />
        <Stat value={mins(avg)} label="Avg MTTR" tone={tone === 'ok' ? 'ok' : 'bad'} />
        <Stat value={metrics.pages} label="Human pages" tone={metrics.pages > 0 ? 'warn' : 'default'} />
        <Stat value={pct(metrics.firstTrySuccess)} label="Resolved first try" />
        <Stat value={num(metrics.repeatMistakes)} label="Repeated mistakes" tone={metrics.repeatMistakes > 0 ? 'bad' : 'default'} />
        <Stat value={pct(metrics.memoryHitRate)} label="Served from memory" tone="brand" />
      </div>
      <div className="mt-5 flex flex-col gap-2">
        <Row icon={<CircleCheck size={13} />} label="Incidents resolved" value={`${metrics.ok} / ${metrics.incidents}`} ratio={metrics.ok / Math.max(1, metrics.incidents)} tone="ok" />
        <Row icon={<PhoneCall size={13} />} label="Escalated to a human" value={String(metrics.pages)} ratio={metrics.pages / Math.max(1, metrics.incidents)} tone="warn" />
        <Row icon={<Repeat size={13} />} label="Repeated a known-bad fix" value={String(metrics.repeatMistakes)} ratio={metrics.repeatMistakes / Math.max(1, metrics.incidents)} tone="bad" />
      </div>
    </Panel>
  )
}

function Row({
  icon,
  label,
  value,
  ratio,
  tone,
}: {
  icon: React.ReactNode
  label: string
  value: string
  ratio: number
  tone: 'ok' | 'warn' | 'bad'
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="text-dim">{icon}</span>
      <span className="w-[190px] flex-none text-[12.5px] text-muted">{label}</span>
      <Meter value={ratio} tone={tone} height={5} label={label} />
      <span className="num w-[52px] flex-none text-right text-[12px] font-semibold">{value}</span>
    </div>
  )
}

function StripRow({
  label,
  tone,
  points,
  onHover,
  active,
}: {
  label: string
  tone: string
  points: ScenarioRun['on']['series']
  onHover?: (i: number | null) => void
  active?: number | null
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex w-[112px] flex-none items-center gap-2 text-[12px] font-medium text-muted">
        <i className="h-2.5 w-2.5 rounded-full" style={{ background: tone }} />
        {label}
      </span>
      <VerdictStrip points={points} onHover={onHover} active={active} />
    </div>
  )
}

function ResultTable({ run, labelOf }: { run: ScenarioRun; labelOf: (id: string) => string }) {
  const rows = run.on.results
  return (
    <Panel title="Full timeline" subtitle="Every incident, both agents, in order." glass="glass">
      <div className="scroll-x max-h-[520px] overflow-y-auto">
        <table className="w-full min-w-[760px] border-collapse text-[12.5px]">
          <thead className="sticky top-0 z-10 bg-[var(--bg-1)]/95 backdrop-blur">
            <tr className="text-left text-[11px] uppercase tracking-wider text-faint">
              <th className="py-2 pr-3 font-medium">#</th>
              <th className="py-2 pr-3 font-medium">Service</th>
              <th className="py-2 pr-3 font-medium">Signature</th>
              <th className="py-2 pr-3 font-medium">Ver</th>
              <th className="py-2 pr-3 font-medium">Stateless</th>
              <th className="py-2 pr-3 font-medium">Memory agent</th>
              <th className="py-2 pr-3 font-medium">Source</th>
              <th className="py-2 pr-3 font-medium text-right">MTTR</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const o = run.off.results[i]
              return (
                <tr key={r.index} className="border-t border-[var(--stroke)]">
                  <td className="num py-2 pr-3 text-dim">{r.index}</td>
                  <td className="py-2 pr-3 font-medium">{r.incident.serviceId}</td>
                  <td className="py-2 pr-3 text-muted">{r.incident.signatureId}</td>
                  <td className="num py-2 pr-3 text-dim">{r.incident.version}</td>
                  <td className="py-2 pr-3">
                    <span className="text-[var(--bad)]">{o?.ok ? '✓' : '✗'}</span> {labelOf(o?.decision.action ?? '')}
                  </td>
                  <td className="py-2 pr-3">
                    <span className={r.ok ? 'text-[var(--ok)]' : 'text-[var(--bad)]'}>{r.ok ? '✓' : '✗'}</span>{' '}
                    {labelOf(r.decision.action)}
                    {r.repeatedMistake && <span className="ml-1.5 text-[10.5px] text-[var(--warn)]">repeat</span>}
                  </td>
                  <td className="py-2 pr-3">
                    <Pill tone={r.decision.source === 'memory' ? 'ok' : r.decision.source === 'transfer' ? 'brand' : 'muted'}>
                      {r.decision.source}
                    </Pill>
                  </td>
                  <td className="num py-2 pr-3 text-right">{Math.round(r.mttrMin)}m</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[11.5px] text-faint">
        Token spend — stateless {compact(run.off.metrics.tokens)} vs memory {compact(run.on.metrics.tokens)}. Memory hits served
        at zero tokens: {num(run.on.metrics.memoryHits)}.
      </p>
    </Panel>
  )
}
