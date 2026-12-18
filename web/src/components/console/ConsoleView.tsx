import { useEffect, useState } from 'react'
import { BookOpen, Lightbulb, Network, Repeat, TerminalSquare } from 'lucide-react'
import { api } from '../../lib/api'
import { useApp } from '../../lib/app-context'
import { cn } from '../../lib/format'
import type { Graph, ScenarioRun } from '../../lib/types'
import { BankInspector, ReflectPanel, TeachPanel } from './Lessons'
import { MemoryGraph } from './MemoryGraph'
import { ScenarioView } from './ScenarioView'
import { Simulator } from './Simulator'
import { Panel, Pill, Segmented } from '../ui/Primitives'
import { SkeletonGraph } from '../ui/Skeleton'

type Tab = 'simulate' | 'scenarios' | 'graph' | 'journal'

const TABS: { value: Tab; label: string; icon: React.ReactNode; title: string }[] = [
  { value: 'simulate', label: 'Simulator', icon: <TerminalSquare size={13} />, title: 'Fire incidents at both agents' },
  { value: 'scenarios', label: 'Scenarios', icon: <Repeat size={13} />, title: 'Replay a scripted A/B timeline' },
  { value: 'graph', label: 'Memory graph', icon: <Network size={13} />, title: 'Explore the retained memory' },
  { value: 'journal', label: 'Journal', icon: <Lightbulb size={13} />, title: 'Reflect, teach and inspect the bank' },
]

export function ConsoleView({ refreshKey, onCommitted }: { refreshKey: number; onCommitted: () => void }) {
  const { config } = useApp()
  const [tab, setTab] = useState<Tab>('simulate')
  const [seen, setSeen] = useState<Set<Tab>>(() => new Set<Tab>(['simulate']))

  const go = (t: Tab) =>
    setSeen((s) => {
      if (s.has(t)) return s
      const next = new Set(s)
      next.add(t)
      return next
    })

  const reset = async () => {
    try {
      await api.reset()
    } finally {
      onCommitted()
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Console header */}
      <div className="flex flex-wrap items-end justify-between gap-5 pt-2">
        <div>
          <Pill tone="brand" dot>
            Operator console
          </Pill>
          <h1 className="mt-3 text-[clamp(24px,3vw,34px)] font-semibold leading-tight tracking-[-0.02em]">
            Run the incident loop yourself
          </h1>
          <p className="mt-2 max-w-[72ch] text-[14px] leading-relaxed text-muted">
            Fire a real incident at both agents, watch the memory agent recall what already failed, replay a full A/B
            timeline, and ask the bank what it has learned. Everything here is live against the API.
          </p>
        </div>
        {config && (
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone={config.memoryMode === 'hindsight' ? 'ok' : 'warn'} dot live={config.memoryMode === 'hindsight'}>
              {config.memoryMode === 'hindsight' ? 'Hindsight memory' : 'Offline memory'}
            </Pill>
            <Pill tone="muted" className="max-w-[220px] truncate" title={config.bank}>
              bank · {config.bank}
            </Pill>
            <Pill tone="muted">model · {config.model}</Pill>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="sticky top-[58px] z-30 -mx-1 px-1 py-1.5 backdrop-blur-xl">
        <Segmented
          options={TABS.map((t) => ({
            value: t.value,
            title: t.title,
            label: (
              <span className="flex items-center gap-1.5">
                {t.icon} {t.label}
              </span>
            ),
          }))}
          value={tab}
          onChange={(v) => {
            setTab(v)
            go(v)
          }}
        />
      </div>

      {/* Panels — kept mounted once visited so session state survives tab switches */}
      <div className={cn(tab === 'simulate' ? '' : 'hidden')}>
        <Simulator onCommitted={onCommitted} onReset={reset} />
      </div>

      {seen.has('scenarios') && (
        <div className={cn(tab === 'scenarios' ? '' : 'hidden')}>
          <ScenariosTab />
        </div>
      )}

      {seen.has('graph') && (
        <div className={cn(tab === 'graph' ? '' : 'hidden')}>
          <GraphTab refreshKey={refreshKey} />
        </div>
      )}

      {seen.has('journal') && (
        <div className={cn(tab === 'journal' ? '' : 'hidden')}>
          <JournalTab refreshKey={refreshKey} onCommitted={onCommitted} />
        </div>
      )}
    </div>
  )
}

/* ── Scenarios ─────────────────────────────────────────────────────────────── */
function ScenariosTab() {
  const { scenarios } = useApp()
  const [id, setId] = useState('')
  const [run, setRun] = useState<ScenarioRun | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!id && scenarios[0]) setId(scenarios[0].id)
  }, [scenarios, id])

  const execute = async () => {
    if (!id || busy) return
    setBusy(true)
    setError(null)
    setRun(null)
    try {
      setRun(await api.scenario(id))
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Panel
        title="Scenario library"
        subtitle="Each scenario is a scripted timeline replayed twice — once stateless, once with Hindsight memory."
        icon={<Repeat size={15} />}
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {scenarios.map((s) => {
            const active = s.id === id
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setId(s.id)}
                className={cn(
                  'group flex flex-col rounded-[14px] border p-4 text-left transition-colors',
                  active
                    ? 'border-[color-mix(in_oklab,var(--brand-2)_55%,transparent)] bg-[var(--brand-bg)]'
                    : 'border-[var(--stroke)] bg-[var(--panel)] hover:border-[var(--stroke-2)]',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13.5px] font-semibold">{s.name}</span>
                  <Pill tone={active ? 'brand' : 'muted'}>{s.size}</Pill>
                </div>
                <p className="mt-1.5 text-[12px] leading-snug text-dim">{s.tagline}</p>
              </button>
            )
          })}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--stroke)] pt-4">
          <p className="text-[12px] text-dim">A full replay runs 20 simulated incidents against both agents and writes learning records to the selected memory bank.</p>
          <button type="button" className="btn btn-primary" onClick={() => void execute()} disabled={!id || busy}>
            {busy ? <Repeat size={14} className="animate-spin" /> : <Repeat size={14} />}
            {busy ? 'Running replay…' : 'Run selected scenario'}
          </button>
        </div>
      </Panel>

      {error && (
        <Panel bodyClassName="px-5 py-6" className="text-center">
          <p className="text-[13px] text-[var(--bad)]">{error}</p>
        </Panel>
      )}

      {!busy && !run && !error && (
        <Panel icon={<Repeat size={15} />} title="Scenario ready" subtitle="Choose a scenario, then start the replay when you are ready.">
          <p className="text-[12.5px] text-dim">The replay is not started automatically. Running it will create simulated outcomes in the selected Hindsight bank.</p>
        </Panel>
      )}

      {busy && !run ? (
        <Panel icon={<Repeat size={15} />} title="Replaying timeline…" subtitle="Running both agents over every incident.">
          <div className="grid gap-5 lg:grid-cols-2">
            <SkeletonGraph height={220} />
            <SkeletonGraph height={220} />
          </div>
        </Panel>
      ) : (
        run && (
          <div style={{ opacity: busy ? 0.55 : 1, transition: 'opacity .3s' }}>
            <ScenarioView run={run} detailed />
          </div>
        )
      )}
    </div>
  )
}

/* ── Graph ─────────────────────────────────────────────────────────────────── */
function GraphTab({ refreshKey }: { refreshKey: number }) {
  const [graph, setGraph] = useState<Graph | null>(null)

  useEffect(() => {
    let alive = true
    api
      .graph()
      .then((g) => {
        if (alive) setGraph(g)
      })
      .catch(() => {
        if (alive) setGraph({ nodes: [], links: [] })
      })
    return () => {
      alive = false
    }
  }, [refreshKey])

  if (!graph) {
    return (
      <Panel
        title="Memory graph"
        subtitle="Services → failure signatures → remediation actions, built from every retained outcome."
        icon={<Network size={15} />}
        bodyClassName="px-3 pb-3 pt-0"
      >
        <SkeletonGraph height={520} />
      </Panel>
    )
  }
  return <MemoryGraph graph={graph} />
}

/* ── Journal ───────────────────────────────────────────────────────────────── */
function JournalTab({ refreshKey, onCommitted }: { refreshKey: number; onCommitted: () => void }) {
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <ReflectPanel refreshKey={refreshKey} />
        <TeachPanel onTaught={onCommitted} />
      </div>
      <Panel
        title="How the agent uses this"
        subtitle="The three Hindsight primitives behind the journal."
        icon={<BookOpen size={15} />}
      >
        <div className="grid gap-4 md:grid-cols-3">
          <Note title="reflect()" body="Turns the pile of retained outcomes into a plain-language lesson the on-call engineer can read at a glance." />
          <Note title="retain()" body="Your postmortem note is written into the bank with a service-scoped tag, so it is recalled on future incidents." />
          <Note title="listMemories()" body="The inspector below reads the exact retained outcomes — the deterministic mirror of what Hindsight holds." />
        </div>
      </Panel>
      <BankInspector refreshKey={refreshKey} />
    </div>
  )
}

function Note({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-[14px] border border-[var(--stroke)] bg-[var(--panel)] p-4">
      <div className="num text-[13px] font-semibold text-[var(--brand-2)]">{title}</div>
      <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">{body}</p>
    </div>
  )
}
