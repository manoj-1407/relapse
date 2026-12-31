import { lazy, Suspense, useEffect, useState } from 'react'
import { Activity, BookOpen, GitBranch, Lightbulb, Network, Newspaper, Repeat, ShoppingCart, TerminalSquare } from 'lucide-react'
import { api } from '../../lib/api'
import { useApp } from '../../lib/app-context'
import { cn } from '../../lib/format'
import type { Graph, ScenarioRun } from '../../lib/types'
import { DigestSheet } from './DigestSheet'
import { BankInspector, ReflectPanel, TeachPanel } from './Lessons'
const MemoryGraph = lazy(() => import('./MemoryGraph').then((m) => ({ default: m.MemoryGraph })))
import { RealIncidents } from './RealIncidents'
import { ScenarioView } from './ScenarioView'
import { Simulator } from './Simulator'
import { Panel, Pill, Segmented } from '../ui/Primitives'
import { SkeletonGraph } from '../ui/Skeleton'

type Tab = 'simulate' | 'scenarios' | 'incidents' | 'graph' | 'journal' | 'digest'

const TABS: { value: Tab; label: string; icon: React.ReactNode; title: string }[] = [
  { value: 'simulate', label: 'Live test', icon: <TerminalSquare size={14} />, title: 'Compare the two agent decisions' },
  { value: 'scenarios', label: 'Scenarios', icon: <Repeat size={14} />, title: 'Replay a scripted incident timeline' },
  { value: 'incidents', label: 'Real incidents', icon: <ShoppingCart size={14} />, title: 'Recorded real-world experiments: checkout and payment incidents' },
  { value: 'graph', label: 'Memory graph', icon: <Network size={14} />, title: 'Explore retained memories' },
  { value: 'journal', label: 'Learning journal', icon: <BookOpen size={14} />, title: 'Teach and inspect memory' },
  { value: 'digest', label: 'Weekly digest', icon: <Newspaper size={14} />, title: 'Digest and service scorecard from real counters' },
]

export function ConsoleView({ refreshKey, onCommitted }: { refreshKey: number; onCommitted: () => void }) {
  const { config, loading, error } = useApp()
  const [tab, setTab] = useState<Tab>('simulate')
  const [seen, setSeen] = useState<Set<Tab>>(() => new Set<Tab>(['simulate']))

  useEffect(() => {
    setSeen((current) => new Set(current).add(tab))
  }, [tab])

  const reset = async () => {
    try {
      await api.reset()
    } finally {
      onCommitted()
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-6 pb-8">
      <section className="surface flex flex-col gap-4 px-5 py-5 sm:px-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-[680px]">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone="brand" dot>INCIDENT WORKBENCH</Pill>
              <span className="text-[11px] text-faint">Controlled simulation · no live infrastructure changes</span>
            </div>
            <h1 className="mt-3 text-[clamp(24px,3vw,32px)] font-semibold leading-[1.08] tracking-[-0.04em]">See what memory changes.</h1>
            <p className="mt-2 max-w-[64ch] text-[13px] leading-6 text-muted">
              Run one incident through a stateless agent and Relapse. Compare the selected action, the evidence used and the recorded outcome.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:w-[460px]">
            <StatusItem label="Memory" value={config?.memoryMode === 'hindsight' ? 'Hindsight' : config ? 'Offline' : loading ? 'Checking' : 'Unknown'} tone={config?.memoryMode === 'hindsight' ? 'ok' : 'warn'} />
            <StatusItem label="Model" value={config?.offline ? 'Heuristic' : config?.llmOnline ? 'Live model' : 'Offline'} title={config?.model} />
            <StatusItem label="Storage" value={config?.database?.online ? 'PostgreSQL' : config?.database?.enabled ? 'Unavailable' : 'Local'} title={config?.database?.online ? 'PostgreSQL persistence is connected' : 'Session state is process-local until PostgreSQL is connected'} tone={config?.database?.online ? 'ok' : config?.database?.enabled ? 'warn' : 'muted'} />
            <StatusItem label="Execution" value="Simulated" tone="brand" />
          </div>
        </div>
        {error && <div role="alert" className="rounded-xl border border-[color-mix(in_oklab,var(--warn)_35%,transparent)] bg-[var(--warn-bg)] px-3 py-2 text-[12px] text-[var(--warn)]">Runtime connection: {error}</div>}
      </section>

      <div className="sticky top-[66px] z-30 -mx-2 flex items-center gap-3 overflow-x-auto border-b border-[var(--stroke)] bg-[color-mix(in_oklab,var(--bg-0)_90%,transparent)] px-2 py-2 backdrop-blur-xl">
        <Segmented
          className="flex-none"
          options={TABS.map((t) => ({ value: t.value, title: t.title, label: <span className="flex items-center gap-2">{t.icon}<span>{t.label}</span></span> }))}
          value={tab}
          onChange={(v) => setTab(v as Tab)}
        />
        <span className="ml-auto hidden items-center gap-1.5 whitespace-nowrap pr-2 text-[10.5px] text-faint md:flex"><Activity size={12} /> Controlled incident environment</span>
      </div>

      <div className={cn(tab === 'simulate' ? '' : 'hidden')}>
        <Simulator onCommitted={onCommitted} onReset={reset} />
      </div>
      {seen.has('scenarios') && <div className={cn(tab === 'scenarios' ? '' : 'hidden')}><ScenariosTab /></div>}
      {seen.has('incidents') && <div className={cn(tab === 'incidents' ? '' : 'hidden')}><RealIncidents /></div>}
      {seen.has('graph') && <div className={cn(tab === 'graph' ? '' : 'hidden')}><GraphTab refreshKey={refreshKey} /></div>}
      {seen.has('journal') && <div className={cn(tab === 'journal' ? '' : 'hidden')}><JournalTab refreshKey={refreshKey} onCommitted={onCommitted} /></div>}
      {seen.has('digest') && <div className={cn(tab === 'digest' ? '' : 'hidden')}><DigestSheet refreshKey={refreshKey} /></div>}
      <div className="flex flex-col gap-2 border-t border-[var(--stroke)] pt-4 text-[10.5px] leading-relaxed text-faint sm:flex-row sm:items-center sm:justify-between">
        <span>Relapse · Hindsight-powered incident memory</span>
        <span>Simulation only · No live infrastructure changes are performed</span>
      </div>
    </div>
  )
}

function StatusItem({ label, value, tone = 'muted', title }: { label: string; value: string; tone?: 'ok' | 'warn' | 'brand' | 'muted'; title?: string }) {
  return <div className="min-w-0 rounded-xl border border-[var(--stroke)] bg-[var(--panel)] px-3 py-2.5" title={title}><div className="text-[10px] uppercase tracking-[0.12em] text-faint">{label}</div><div className={cn('mt-1 truncate text-[12px] font-semibold', tone === 'ok' && 'text-[var(--ok)]', tone === 'warn' && 'text-[var(--warn)]', tone === 'brand' && 'text-[var(--brand-2)]')}>{value}</div></div>
}

function ScenariosTab() {
  const { scenarios } = useApp()
  const [id, setId] = useState('')
  const [run, setRun] = useState<ScenarioRun | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { if (!id && scenarios[0]) setId(scenarios[0].id) }, [scenarios, id])

  const execute = async () => {
    if (!id || busy) return
    setBusy(true); setError(null); setRun(null)
    try { setRun(await api.scenario(id)) }
    catch (e: unknown) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(false) }
  }

  return <div className="flex flex-col gap-5">
    <Panel title="Choose an incident timeline" subtitle="Each scenario replays the same sequence against both agents so you can compare how memory changes later decisions." icon={<Repeat size={15} />}>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {scenarios.map((s) => <button key={s.id} type="button" onClick={() => setId(s.id)} className={cn('group rounded-xl border p-4 text-left transition-all', id === s.id ? 'border-[color-mix(in_oklab,var(--brand-2)_60%,transparent)] bg-[var(--brand-bg)] shadow-[0_0_0_1px_var(--ring)]' : 'border-[var(--stroke)] bg-[var(--panel)] hover:border-[var(--stroke-2)]')}>
          <div className="flex items-center justify-between gap-2"><span className="text-[13px] font-semibold">{s.name}</span><Pill tone={id === s.id ? 'brand' : 'muted'}>{s.size}</Pill></div>
          <p className="mt-2 text-[12px] leading-relaxed text-dim">{s.tagline}</p>
        </button>)}
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--stroke)] pt-4">
        <p className="max-w-[58ch] text-[11.5px] leading-relaxed text-faint">A replay runs the scripted incidents and writes simulated outcomes to the selected memory bank.</p>
        <button type="button" className="btn btn-primary" onClick={() => void execute()} disabled={!id || busy}>{busy ? <Repeat size={14} className="animate-spin" /> : <Repeat size={14} />}{busy ? 'Running scenario…' : 'Run scenario'}</button>
      </div>
    </Panel>
    {error && <Panel className="text-center"><p className="text-[13px] text-[var(--bad)]">{error}</p></Panel>}
    {run && <ScenarioView run={run} detailed />}
    {!run && !busy && !error && <Panel title="Ready when you are" subtitle="Select a scenario above to inspect how the two agents behave over time." icon={<GitBranch size={15} />} />}
  </div>
}

function GraphTab({ refreshKey }: { refreshKey: number }) {
  const [graph, setGraph] = useState<Graph | null>(null)
  useEffect(() => {
    let alive = true
    api.graph().then((g) => { if (alive) setGraph(g) }).catch(() => { if (alive) setGraph({ nodes: [], links: [] }) })
    return () => { alive = false }
  }, [refreshKey])
  if (!graph) return <Panel title="Memory graph" subtitle="Services, failure signatures and remediation outcomes retained by the memory system." icon={<Network size={15} />} bodyClassName="px-3 pb-3 pt-0"><SkeletonGraph height={520} /></Panel>
  return <Suspense fallback={<Panel title="Memory graph" icon={<Network size={15} />}><SkeletonGraph height={520} /></Panel>}><MemoryGraph graph={graph} /></Suspense>
}

function JournalTab({ refreshKey, onCommitted }: { refreshKey: number; onCommitted: () => void }) {
  return <div className="flex flex-col gap-5">
    <div className="grid gap-5 xl:grid-cols-2"><ReflectPanel refreshKey={refreshKey} /><TeachPanel onTaught={onCommitted} /></div>
    <Panel title="The memory lifecycle" subtitle="Four Hindsight operations give the agent a way to store, retrieve and consolidate experience." icon={<Lightbulb size={15} />}>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Lifecycle title="createBank()" body="Creates the SRE memory bank that holds incident experience." />
        <Lifecycle title="retain()" body="Stores observed outcomes and operator postmortem notes." />
        <Lifecycle title="recall()" body="Retrieves relevant experience before a new decision." />
        <Lifecycle title="reflect()" body="Consolidates recurring patterns into lessons for operators." />
      </div>
    </Panel>
    <BankInspector refreshKey={refreshKey} />
  </div>
}

function Lifecycle({ title, body }: { title: string; body: string }) {
  return <div className="rounded-xl border border-[var(--stroke)] bg-[var(--panel)] p-4"><div className="num text-[12px] font-semibold text-[var(--brand-2)]">{title}</div><p className="mt-2 text-[12px] leading-relaxed text-muted">{body}</p></div>
}
