import { useEffect, useState } from 'react'
import { AlertTriangle, Brain, Play, RefreshCw, Sparkles, Timer } from 'lucide-react'
import { api } from '../lib/api'
import { cn } from '../lib/format'
import type { ScenarioMeta, ScenarioRun } from '../lib/types'
import { ScenarioView } from '../components/console/ScenarioView'
import { Pill } from '../components/ui/Primitives'
import { Band, Callout, CtaBand, PageHero } from './blocks'
import { MarketingPage } from './chrome'

/** Scenario ids the public endpoint is allowed to replay (mirrors the server). */
const DEMO_SCENARIOS = ['migration', 'onboarding']

/**
 * Public, no-sign-in live proof. Runs a curated scenario in a sandboxed memory
 * bank on the server and renders the full stateless-vs-memory comparison in the
 * same view the operator console uses.
 */
export function DemoPage() {
  const [scenarios, setScenarios] = useState<ScenarioMeta[]>([])
  const [active, setActive] = useState('migration')
  const [run, setRun] = useState<(ScenarioRun & { demo: boolean }) | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    api
      .scenarios()
      .then((all) => {
        if (alive) setScenarios(all.filter((s) => DEMO_SCENARIOS.includes(s.id)))
      })
      .catch(() => {
        /* scenario metadata is decorative; the picker still works */
      })
    return () => {
      alive = false
    }
  }, [])

  const start = async (id: string) => {
    setActive(id)
    setBusy(true)
    setError(null)
    setRun(null)
    try {
      setRun(await api.demoRun(id))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The demo could not run. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const chosen = scenarios.find((s) => s.id === active)

  return (
    <MarketingPage
      title="Live proof"
      description="Run a real scripted incident on the live service: a stateless agent against a memory-backed one, side by side."
    >
      <PageHero
        eyebrow="Live proof · no sign-in required"
        title={<>Watch the memory agent <span className="gradient-text">learn on the spot.</span></>}
        lead="This is not a video or a mock. Pick a scenario and the live service replays the same incident timeline through two agents — a stateless baseline and Relapse — then shows exactly where memory changed the decision."
        actions={[{ label: 'Run the migration scenario', onClick: () => void start('migration'), primary: true }]}
        meta={
          <div className="flex flex-wrap items-center gap-3">
            <Pill tone="ok" dot live>live service</Pill>
            <span className="text-[12px] text-faint">Sandboxed per run · rate-limited · never touches the operator console</span>
          </div>
        }
      />

      <Band eyebrow="Pick a scenario" title="Two incidents, one lesson" align="left">
        <div className="grid gap-4 md:grid-cols-2">
          {DEMO_SCENARIOS.map((id) => {
            const meta = scenarios.find((s) => s.id === id)
            const isActive = active === id
            return (
              <button
                key={id}
                type="button"
                onClick={() => void start(id)}
                disabled={busy}
                className={cn(
                  'group flex flex-col rounded-2xl border bg-[var(--panel)] p-5 text-left transition-all duration-300',
                  isActive ? 'border-[color-mix(in_oklab,var(--brand-2)_50%,var(--stroke-2))] shadow-[var(--shadow-lg)]' : 'border-[var(--stroke-2)] hover:-translate-y-0.5 hover:border-[color-mix(in_oklab,var(--brand-2)_35%,var(--stroke-2))]',
                  busy && 'cursor-not-allowed opacity-70',
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="grid h-10 w-10 place-items-center rounded-xl border border-[var(--stroke-2)] bg-[var(--panel-2)] text-[var(--brand-2)]">
                    {id === 'migration' ? <Timer size={17} /> : <Sparkles size={17} />}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--brand-2)]">
                    <Play size={12} /> Run
                  </span>
                </div>
                <h3 className="mt-4 text-[16px] font-semibold">{meta?.name ?? id}</h3>
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">{meta?.tagline ?? 'Replay a scripted incident timeline.'}</p>
                {meta && <div className="mt-3 text-[11px] text-faint">{meta.size} incidents · offline-deterministic</div>}
              </button>
            )
          })}
        </div>

        {chosen && (
          <p className="mt-4 text-[12.5px] leading-relaxed text-muted">
            <strong className="text-[var(--fg)]">{chosen.name}.</strong> {chosen.story}
          </p>
        )}
      </Band>

      <Band eyebrow="Result" title="Stateless vs memory, on the same timeline">
        {busy && (
          <div className="flex items-center gap-3 rounded-2xl border border-[var(--stroke)] bg-[var(--panel)] px-5 py-6 text-[13px] text-muted">
            <RefreshCw size={15} className="animate-spin text-[var(--brand-2)]" />
            Replaying the incident through both agents…
          </div>
        )}

        {error && !busy && (
          <Callout tone="warn" title="The demo did not run">
            {error}
          </Callout>
        )}

        {run && !busy && <ScenarioView run={run} detailed />}

        {!run && !busy && !error && (
          <Callout tone="brand" title="Nothing running yet">
            Choose a scenario above — the comparison appears here in a few seconds.
          </Callout>
        )}
      </Band>

      <Band eyebrow="What you just saw" title="Why memory wins here" align="left">
        <div className="grid gap-4 md:grid-cols-3">
          {[
            { icon: <AlertTriangle size={16} />, title: 'The stateless agent repeats itself', body: 'With no memory, every incident is the first it has ever seen. It reaches for the generic fix and repeats mistakes it has already made.' },
            { icon: <Brain size={16} />, title: 'The memory agent constrains itself', body: 'Recalled outcomes remove known-bad actions and reuse proven ones, so it stops repeating mistakes and cuts MTTR as the run progresses.' },
            { icon: <RefreshCw size={16} />, title: 'The gap is measured, not claimed', body: 'Both agents run the identical timeline. The difference in resolution, MTTR, pages and repeated mistakes is computed, not asserted.' },
          ].map((item) => (
            <div key={item.title} className="rounded-2xl border border-[var(--stroke)] bg-[var(--panel)] p-5">
              <span className="grid h-9 w-9 place-items-center rounded-[11px] border border-[var(--stroke-2)] bg-[var(--panel-2)] text-[var(--brand-2)]">{item.icon}</span>
              <h3 className="mt-4 text-[14px] font-semibold">{item.title}</h3>
              <p className="mt-2 text-[12.5px] leading-relaxed text-muted">{item.body}</p>
            </div>
          ))}
        </div>
      </Band>

      <CtaBand
        title="Want the full console?"
        body="The operator console adds a live incident lab, the memory graph, the learning journal, an integrity lab and the Hindsight surface — behind an operator login."
        primary={{ label: 'Open the operator console', to: '/console', primary: true }}
        secondary={{ label: 'How it works', to: '/how-it-works' }}
      />
    </MarketingPage>
  )
}
