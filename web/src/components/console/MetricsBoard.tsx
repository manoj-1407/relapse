import { Activity, Brain, Clock3, Coins, Repeat, Rocket, ShieldCheck, Users } from 'lucide-react'
import { compact, mins, num, pct } from '../../lib/format'
import type { IncidentResult, Metrics } from '../../lib/types'
import { Donut, Sparkline } from '../ui/Charts'
import { Meter, Panel, Stat } from '../ui/Primitives'

export function MetricsBoard({ metrics, history }: { metrics: Metrics; history: IncidentResult[] }) {
  const on = history.map((h) => h.mttrMin)
  const resolvedRatio = metrics.incidents ? metrics.ok / metrics.incidents : 0

  return (
    <div className="grid gap-5 xl:grid-cols-[1.35fr_1fr]">
      <Panel
        title="Session performance"
        subtitle="Every incident you fire in this console, accumulated."
        icon={<Activity size={15} />}
      >
        <div className="grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-3">
          <Stat value={num(metrics.incidents)} label="Incidents handled" icon={<Rocket size={13} />} />
          <Stat value={num(metrics.ok)} label="Resolved" tone="ok" icon={<ShieldCheck size={13} />} />
          <Stat
            value={mins(metrics.incidents ? metrics.mttrMin / metrics.incidents : 0)}
            label="Avg MTTR"
            tone="brand"
            icon={<Clock3 size={13} />}
          />
          <Stat value={num(metrics.pages)} label="Human pages" tone={metrics.pages ? 'warn' : 'default'} icon={<Users size={13} />} />
          <Stat value={pct(metrics.firstTrySuccess)} label="Fixed first try" icon={<ShieldCheck size={13} />} />
          <Stat value={num(metrics.repeatMistakes)} label="Repeated mistakes" tone={metrics.repeatMistakes ? 'bad' : 'default'} icon={<Repeat size={13} />} />
        </div>

        <div className="mt-6 flex flex-col gap-3">
          <MeterRow label="Memory used on decisions" value={metrics.memoryHitRate} tone="brand" suffix={pct(metrics.memoryHitRate)} />
          <MeterRow label="Resolved without a human" value={resolvedRatio} tone="ok" suffix={`${num(metrics.ok)}/${num(metrics.incidents)}`} />
          <MeterRow
            label="Token spend"
            value={metrics.incidents ? metrics.tokens / Math.max(1, metrics.incidents * 900) : 0}
            tone="warn"
            suffix={compact(metrics.tokens)}
          />
        </div>
      </Panel>

      <div className="grid gap-5">
        <Panel title="Resolution quality" subtitle="Share of incidents fixed end-to-end." icon={<Brain size={15} />} bodyClassName="px-5 pb-5 pt-0">
          <div className="flex items-center gap-6">
            <Donut value={resolvedRatio} label={pct(resolvedRatio)} sub="resolved" tone={resolvedRatio > 0.6 ? 'ok' : 'warn'} />
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              <div className="flex items-center justify-between text-[12.5px]">
                <span className="text-dim">Fixed by memory</span>
                <span className="num font-semibold">{num(metrics.memoryHits)}</span>
              </div>
              <div className="flex items-center justify-between text-[12.5px]">
                <span className="text-dim">Escalated</span>
                <span className="num font-semibold text-[var(--warn)]">{num(metrics.pages)}</span>
              </div>
              <div className="flex items-center justify-between text-[12.5px]">
                <span className="flex items-center gap-1.5 text-dim">
                  <Coins size={12} /> Tokens spent
                </span>
                <span className="num font-semibold">{compact(metrics.tokens)}</span>
              </div>
            </div>
          </div>
        </Panel>

        <Panel title="MTTR per incident" subtitle="The tail is where humans get paged." icon={<Clock3 size={15} />} bodyClassName="px-5 pb-4 pt-0">
          {on.length >= 2 ? (
            <Sparkline values={on} tone="brand" height={64} />
          ) : (
            <div className="grid h-[64px] place-items-center text-[12px] text-faint">Fire two incidents to see the trend.</div>
          )}
          <div className="mt-1 flex justify-between text-[10.5px] text-faint">
            <span>oldest</span>
            <span>latest</span>
          </div>
        </Panel>
      </div>
    </div>
  )
}

function MeterRow({
  label,
  value,
  tone,
  suffix,
}: {
  label: string
  value: number
  tone: 'ok' | 'warn' | 'brand'
  suffix: string
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-[190px] flex-none text-[12.5px] text-muted">{label}</span>
      <Meter value={value} tone={tone} height={6} label={label} />
      <span className="num w-[70px] flex-none text-right text-[12px] font-semibold">{suffix}</span>
    </div>
  )
}
