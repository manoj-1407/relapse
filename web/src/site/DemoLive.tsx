import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Brain, Play, RefreshCw, Sparkles, Timer } from 'lucide-react'
import { api, streamScenarioJob, type ScenarioJobSnapshot } from '../lib/api'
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
  const [progress, setProgress] = useState<ScenarioJobSnapshot | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => () => abortRef.current?.abort(), [])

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
    // Each run is a resumable server job with streamed progress. The live
    // run takes longer than one proxy response allows, so it is never awaited
    // as a single synchronous request.
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setActive(id)
    setBusy(true)
    setError(null)
    setRun(null)
    setProgress(null)
    try {
      const created = await api.startDemoJob(id)
      if (controller.signal.aborted) return
      setProgress(created)
      let snapshot: ScenarioJobSnapshot = created
      if (created.state === 'running') {
        snapshot = await new Promise<ScenarioJobSnapshot>((resolve, reject) => {
          let settled = false
          const finish = (fn: () => void) => { if (!settled) { settled = true; fn() } }
          void streamScenarioJob(
            created.id,
            {
              onProgress: (next) => { if (!controller.signal.aborted) setProgress(next) },
              onDone: (next) => finish(() => resolve(next)),
              onError: (message) => finish(() => reject(new Error(message))),
              onDisconnect: () => finish(() => reject(new Error('disconnected'))),
            },
            controller.signal,
          ).catch((cause: unknown) => {
            if (controller.signal.aborted) return
            // The stream dropped (or the job ended between events); poll the job below.
            if (cause instanceof Error && /^404\b/.test(cause.message)) finish(() => reject(cause))
            else finish(() => reject(new Error('disconnected')))
          })
        }).catch(async (cause: unknown) => {
          if (controller.signal.aborted) throw cause
          if (cause instanceof Error && /^404\b/.test(cause.message)) throw cause
          // Fall back to polling the job; it keeps running server-side.
          const deadline = Date.now() + 10 * 60_000
          for (;;) {
            if (controller.signal.aborted) throw new Error('Cancelled.')
            if (Date.now() > deadline) throw new Error('The demo is still running after 10 minutes. Try again shortly.')
            const snap = await api.scenarioJob(created.id)
            if (!controller.signal.aborted) setProgress(snap)
            if (snap.state === 'done') return snap
            if (snap.state === 'error') throw new Error(snap.error ?? 'The demo failed.')
            await new Promise((r) => setTimeout(r, 2_000))
          }
        })
      }
      if (snapshot.state === 'error') throw new Error(snapshot.error ?? 'The demo failed.')
      if (!snapshot.result) throw new Error('The demo finished without a result.')
      if (!controller.signal.aborted) setRun({ ...snapshot.result, demo: true })
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'The demo could not run. Please try again.')
    } finally {
      if (abortRef.current === controller) setBusy(false)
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
          <div className="rounded-2xl border border-[var(--stroke)] bg-[var(--panel)] px-5 py-6 text-[13px] text-muted">
            <div className="flex items-center gap-3">
              <RefreshCw size={15} className="animate-spin text-[var(--brand-2)]" />
              Replaying the incident through both agents…
            </div>
            {progress?.progress && (
              <div className="mt-4 max-w-md">
                <div className="flex items-center justify-between text-[11.5px]">
                  <span>{progress.progress.phase === 'without-memory' ? 'Without memory' : 'With Relapse'}</span>
                  <span className="mono">{progress.progress.completed} / {progress.progress.total}</span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--panel-3)]">
                  <div className="h-full bg-[var(--brand-2)] transition-all" style={{ width: `${Math.max(4, (progress.progress.completed / Math.max(1, progress.progress.total)) * 100)}%` }} />
                </div>
              </div>
            )}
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
