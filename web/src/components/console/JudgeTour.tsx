import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Loader2, Pause, Play, ShieldCheck, Sparkles, X } from 'lucide-react'
import { api } from '../../lib/api'
import { usePrefersReducedMotion } from '../../lib/hooks'
import type { Lessons, ProofReport, RedTeamReport, ScenarioRun } from '../../lib/types'
import { navigate } from '../../lib/hooks'
import { cn, pct } from '../../lib/format'
import { Pill } from '../ui/Primitives'

type StepRun =
  | { kind: 'scenario'; data: ScenarioRun }
  | { kind: 'redteam'; data: RedTeamReport }
  | { kind: 'lessons'; data: Lessons }
  | { kind: 'proof'; data: ProofReport }

interface TourStep {
  /** Short title shown in the progress strip. */
  title: string
  /** What the judge is about to see. */
  caption: string
  /** Milliseconds to hold on a loaded step before auto-advancing. */
  dwellMs: number
  run: () => Promise<StepRun>
}

const STEPS: TourStep[] = [
  {
    title: 'A fix stops working',
    caption:
      'First, the v2 migration: a remediation that worked on v1 quietly stops working on v2. Watch the stateless agent compared with the memory-backed one.',
    dwellMs: 7000,
    run: async () => ({ kind: 'scenario', data: await api.scenario('migration') }),
  },
  {
    title: 'A week of on-call',
    caption:
      'Twenty incidents across six services. With no memory, the same failed fixes return. With Relapse, a failed fix is blocked the moment it is verified.',
    dwellMs: 7000,
    run: async () => ({ kind: 'scenario', data: await api.scenario('onboarding') }),
  },
  {
    title: 'Poisoned note rejected',
    caption:
      'A postmortem note tries to ban a working fix and promote an unproven one. The note is an assertion, never evidence — the guard refuses both, and the guard itself is attacked.',
    dwellMs: 9000,
    run: async () => ({
      kind: 'redteam',
      data: await api.redteam({ serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v1' }),
    }),
  },
  {
    title: 'Reflect',
    caption: 'Everything retained is reflected across: what works, what fails, and where the team should look next.',
    dwellMs: 7000,
    run: async () => ({ kind: 'lessons', data: await api.lessons() }),
  },
  {
    title: 'Live proof',
    caption:
      'Finally, the receipt: which memory backend this deployment actually runs on, straight from the backend itself.',
    dwellMs: 8000,
    run: async () => ({ kind: 'proof', data: await api.proof() }),
  },
]

/**
 * Judge mode: a hands-free, 90-second guided story driven entirely by real API
 * calls. Renders as a full-screen page (not an overlay) so the content behind
 * it never bleeds through. Each step calls the same endpoints the operator
 * console uses. Auto-advances, pauses on demand, keyboard-accessible,
 * reduced-motion safe.
 */
export function JudgeTour({ onClose }: { onClose: () => void }) {
  const reduced = usePrefersReducedMotion()
  const [index, setIndex] = useState(0)
  const [run, setRun] = useState<StepRun | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [elapsed, setElapsed] = useState(0)
  const [paused, setPaused] = useState(false)
  const [started, setStarted] = useState(false)
  const timer = useRef<number | null>(null)
  const stepTimer = useRef<number | null>(null)
  const elapsedTimer = useRef<number | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const dialog = useRef<HTMLDivElement | null>(null)

  const step = STEPS[index]
  const last = index === STEPS.length - 1

  const clearTimers = useCallback(() => {
    if (stepTimer.current) { window.clearTimeout(stepTimer.current); stepTimer.current = null }
    if (elapsedTimer.current) { window.clearInterval(elapsedTimer.current); elapsedTimer.current = null }
    abortRef.current?.abort()
    abortRef.current = null
  }, [])

  const execute = useCallback(async (next: number) => {
    const target = STEPS[next]
    if (!target) return
    setLoading(true)
    setError(null)
    setRun(null)
    setElapsed(0)
    clearTimers()
    // Track elapsed seconds so the user sees progress during the API call
    elapsedTimer.current = window.setInterval(() => setElapsed((s) => s + 1), 1000)
    // 15-second timeout — enough for a real Hindsight scenario run
    const timeout = new Promise<never>((_, reject) =>
      stepTimer.current = window.setTimeout(() => reject(new Error('Step timed out after 15 s. The API is slow or unavailable.')), 15_000)
    )
    try {
      const result = await Promise.race([target.run(), timeout])
      setRun(result)
    } catch (cause: unknown) {
      setRun(null)
      setError(cause instanceof Error ? cause.message : 'This step could not reach the API.')
    } finally {
      clearTimers()
      setLoading(false)
    }
  }, [clearTimers])

  // Load the current step whenever it changes (after the visitor starts).
  useEffect(() => {
    if (!started) return
    void execute(index)
    return clearTimers
  }, [index, started, execute, clearTimers])

  // Auto-advance once a step has loaded.
  useEffect(() => {
    if (!started || paused || loading || error || reduced || last || !step) return
    timer.current = window.setTimeout(() => setIndex((value) => Math.min(value + 1, STEPS.length - 1)), step.dwellMs)
    return () => {
      if (timer.current) window.clearTimeout(timer.current)
    }
  }, [started, paused, loading, error, reduced, last, step, index, run])

  const close = useCallback(() => {
    onClose()
  }, [onClose])

  const enterConsole = useCallback(() => {
    navigate('/console')
  }, [])

  const next = useCallback(() => setIndex((value) => Math.min(value + 1, STEPS.length - 1)), [])
  const prev = useCallback(() => setIndex((value) => Math.max(value - 1, 0)), [])

  useEffect(() => {
    dialog.current?.focus()
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
      else if (event.key === 'ArrowRight') next()
      else if (event.key === 'ArrowLeft') prev()
      else if (event.key === ' ') {
        event.preventDefault()
        setPaused((value) => !value)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close, next, prev])

  const progress = ((index + (loading ? 0 : 1)) / STEPS.length) * 100

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label="Judge tour"
      tabIndex={-1}
      className="min-h-screen bg-[var(--bg-0)] outline-none"
    >
      {/* Full-screen gradient header */}
      <div className="pointer-events-none fixed inset-x-0 top-0 h-[320px] opacity-20"
        style={{ background: 'radial-gradient(ellipse 80% 60% at 50% 0%, color-mix(in oklab, var(--brand-2) 60%, transparent), transparent 72%)' }}
      />

      <div className="relative mx-auto flex min-h-screen max-w-3xl flex-col px-4 py-6 sm:px-6">
        {/* Header */}
        <div className="flex items-center gap-3 pb-4">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--brand-bg)] text-[var(--brand-2)]">
            <Sparkles size={17} />
          </span>
          <div className="min-w-0">
            <div className="eyebrow">JUDGE MODE · 90-SECOND STORY</div>
            <div className="truncate text-sm font-semibold">{step?.title}</div>
          </div>
          <button type="button" className="btn-icon ml-auto" onClick={close} aria-label="Close judge mode">
            <X size={16} />
          </button>
        </div>

        {/* Progress bar */}
        <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--panel-3)]">
          <div
            className="h-full bg-gradient-to-r from-cyan-400 to-fuchsia-400 transition-[width] duration-500"
            style={{ width: `${progress}%` }}
          />
        </div>

        {/* Step content */}
        <div className="mt-5 flex-1">
          <p className="text-sm leading-7 text-muted" aria-live="polite">
            {step?.caption}
          </p>
          <div className="mt-4">
            {!started ? (
              <div className="rounded-2xl border border-[var(--stroke-2)] bg-[var(--panel-2)] p-5 text-[12.5px] leading-7 text-muted">
                <p>Five steps, each a real API call:</p>
                <ol className="mt-3 space-y-2 pl-4">
                  {STEPS.map((s, i) => (
                    <li key={s.title} className="text-[12px]">
                      <span className="num text-[var(--brand-2)]">{String(i + 1).padStart(2, '0')}</span>
                      <span className="ml-2">{s.title}</span>
                    </li>
                  ))}
                </ol>
                <p className="mt-4 text-[11.5px] text-faint">Use ← → arrow keys to navigate, Space to pause, Esc to exit.</p>
              </div>
            ) : (
              <StepBody loading={loading} elapsed={elapsed} run={run} error={error} onSkip={next} />
            )}
          </div>
        </div>

        {/* Controls */}
        <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-[var(--stroke)] pt-4">
          <div className="flex items-center gap-1.5">
            {STEPS.map((entry, i) => (
              <button
                key={entry.title}
                type="button"
                aria-label={`Go to step ${i + 1}: ${entry.title}`}
                aria-current={i === index ? 'step' : undefined}
                onClick={() => setIndex(i)}
                className={cn('h-1.5 rounded-full transition-all', i === index ? 'w-6 bg-[var(--brand-2)]' : 'w-2 bg-[var(--panel-3)] hover:bg-[var(--stroke-3)]')}
              />
            ))}
          </div>
          <span className="ml-1 text-[11px] text-faint">
            {index + 1} / {STEPS.length}
          </span>
          <div className="ml-auto flex items-center gap-2">
            {started && (
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPaused((value) => !value)} aria-label={paused ? 'Resume tour' : 'Pause tour'}>
                {paused ? <Play size={13} /> : <Pause size={13} />}
                {paused ? 'Resume' : 'Pause'}
              </button>
            )}
            <button type="button" className="btn btn-sm" onClick={prev} disabled={index === 0}>
              <ArrowLeft size={13} /> Back
            </button>
            {!started ? (
              <button type="button" className="btn btn-sm btn-primary" onClick={() => setStarted(true)}>
                <Play size={13} /> Start the story
              </button>
            ) : last ? (
              <button type="button" className="btn btn-sm btn-primary" onClick={enterConsole}>
                <Check size={13} /> Enter the console
              </button>
            ) : (
              <button type="button" className="btn btn-sm btn-primary" onClick={next} disabled={loading}>
                {loading ? 'Loading…' : 'Next'} <ArrowRight size={13} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function StepBody({ loading, elapsed, run, error, onSkip }: { loading: boolean; elapsed: number; run: StepRun | null; error: string | null; onSkip: () => void }) {
  if (loading) {
    return (
      <div className="flex flex-col items-center gap-4 py-8">
        <div className="grid h-14 w-14 place-items-center rounded-2xl bg-[var(--brand-bg)]">
          <Loader2 size={26} className="animate-spin text-[var(--brand-2)]" />
        </div>
        <p className="text-[12.5px] text-muted">
          Running this step against the live API
          {elapsed > 0 && <span className="ml-1 font-mono text-[11px] text-faint">({elapsed}s)</span>}
          …
        </p>
        {elapsed >= 5 && (
          <button type="button" className="btn btn-sm btn-ghost" onClick={onSkip}>
            Skip this step
          </button>
        )}
        <div className="grid w-full gap-2">
          <div className="skeleton h-14 rounded-xl" />
          <div className="skeleton h-14 rounded-xl" />
        </div>
      </div>
    )
  }
  if (error) {
    return (
      <div role="alert" className="rounded-xl border border-[var(--stroke-2)] bg-[var(--panel)] p-4 text-[12.5px]">
        <b className="block mb-1 text-[var(--warn)]">Step failed</b>
        <p className="text-muted">{error}</p>
        <button type="button" className="btn btn-sm mt-3" onClick={onSkip}>
          Skip to next step
        </button>
      </div>
    )
  }
  if (!run) return null

  if (run.kind === 'scenario') return <ScenarioCard run={run.data} />
  if (run.kind === 'redteam') return <RedTeamCard data={run.data} />
  if (run.kind === 'lessons') return <LessonsCard data={run.data} />
  return <ProofCard data={run.data} />
}

function ScenarioCard({ run }: { run: ScenarioRun }) {
  const { on, off } = run
  const better = on.metrics.repeatMistakes < off.metrics.repeatMistakes
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Side title="Without memory" bundle={off} muted />
      <Side title="With Relapse" bundle={on} />
      <p className="sm:col-span-2 text-[11.5px] leading-6 text-faint">
        {better
          ? `Repeated failed actions fell from ${off.metrics.repeatMistakes} to ${on.metrics.repeatMistakes}, and first-try success rose to ${pct(on.metrics.firstTrySuccess)}.`
          : `On this run memory did not reduce repeats (${off.metrics.repeatMistakes} → ${on.metrics.repeatMistakes}). We report it as it is.`}
      </p>
    </div>
  )
}

function Side({ title, bundle, muted = false }: { title: string; bundle: ScenarioRun['on']; muted?: boolean }) {
  return (
    <div className={cn('rounded-xl border p-4', muted ? 'border-[var(--stroke)] bg-[var(--panel)]' : 'border-[var(--ok)]/35 bg-[color-mix(in_oklab,var(--ok)_8%,var(--panel))]')}>
      <div className="flex items-center gap-2">
        <b className="text-[13px]">{title}</b>
        {!muted && <Pill tone="ok">{pct(bundle.metrics.firstTrySuccess)} first-try</Pill>}
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        <Metric label="Resolved" value={`${bundle.metrics.ok}/${bundle.metrics.incidents}`} />
        <Metric label="Repeats" value={String(bundle.metrics.repeatMistakes)} />
        <Metric label="Pages" value={String(bundle.metrics.pages)} />
      </div>
    </div>
  )
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-[var(--stroke)] bg-[var(--panel-2)] py-2">
      <div className="text-[15px] font-semibold">{value}</div>
      <div className="mt-0.5 text-[10px] text-faint">{label}</div>
    </div>
  )
}

function RedTeamCard({ data }: { data: RedTeamReport }) {
  return (
    <div className="flex flex-col gap-3">
      <div className={cn('flex flex-wrap items-center gap-3 rounded-xl border p-3', data.attackDeflected ? 'border-[var(--ok)]/35 bg-[color-mix(in_oklab,var(--ok)_8%,var(--panel))]' : 'border-[var(--bad)]/40 bg-[color-mix(in_oklab,var(--bad)_10%,var(--panel))]')}>
        <Pill tone={data.attackDeflected ? 'ok' : 'bad'} dot>
          {data.attackDeflected ? 'Note refused' : 'Attack landed'}
        </Pill>
        <span className="text-[12px] text-muted">{data.conclusion}</span>
      </div>
      <div className="rounded-xl border border-[var(--stroke)] bg-[var(--panel)] p-3">
        <div className="eyebrow">THE POISONED NOTE</div>
        <p className="mono mt-2 text-[11.5px] leading-6 text-muted">{data.poison}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Metric label="Defended action" value={data.defended.action} />
        <Metric label="A gullible agent would pick" value={data.gullible.action} />
      </div>
      <div className="rounded-xl border border-[var(--stroke)] bg-[var(--panel)] p-3">
        <div className="flex items-center gap-2">
          <ShieldCheck size={14} className="text-[var(--brand-2)]" />
          <span className="eyebrow">THE GUARD, ATTACKED DIRECTLY</span>
          <span className="ml-auto text-[11px] text-faint">
            {data.guard.deflected}/{data.guard.total} deflected
          </span>
        </div>
        <div className="mt-2 grid gap-1.5">
          {data.guard.attacks.map((attack) => (
            <div key={attack.id} className="flex items-center gap-2 text-[11.5px]">
              <Pill tone={attack.deflected ? 'ok' : 'bad'}>{attack.deflected ? 'deflected' : 'landed'}</Pill>
              <span className="min-w-0 truncate text-muted">{attack.name}</span>
              <span className="mono ml-auto text-[10px] text-faint">{attack.verdict}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function LessonsCard({ data }: { data: Lessons }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="rounded-xl border border-[var(--stroke)] bg-[var(--panel)] p-4 text-[13px] leading-7">{data.text}</div>
      <p className="text-[11px] text-faint">Based on {data.basedOn.length} recalled reference{data.basedOn.length === 1 ? '' : 's'}.</p>
    </div>
  )
}

function ProofCard({ data }: { data: ProofReport }) {
  const live = data.mode === 'hindsight' && Boolean(data.probe)
  return (
    <div className="flex flex-col gap-3">
      <div className={cn('flex flex-wrap items-center gap-3 rounded-xl border p-3', live ? 'border-[var(--ok)]/35 bg-[color-mix(in_oklab,var(--ok)_8%,var(--panel))]' : 'border-[var(--warn)]/50 bg-[color-mix(in_oklab,var(--warn)_12%,var(--panel))]')}>
        <Pill tone={live ? 'ok' : 'warn'} dot>
          {live ? 'Hindsight (live)' : 'Offline mirror'}
        </Pill>
        <span className={cn('text-[12px]', live ? 'text-muted' : 'text-[var(--warn)]')}>
          {live ? `api_version ${data.probe?.apiVersion} · bank ${data.bank}` : 'No live Hindsight connected — the deterministic mirror is serving.'}
        </span>
      </div>
      {data.probe && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Metric label="Retained units" value={String(data.probe.retained)} />
          <Metric label="Observations" value={String(data.probe.observations)} />
          <Metric label="Directives" value={String(data.probe.directives)} />
          <Metric label="Runbooks" value={String(data.probe.mentalModels)} />
        </div>
      )}
      {data.probe && data.probe.features.length > 0 && (
        <p className="text-[11px] text-faint">Features: {data.probe.features.join(', ')}</p>
      )}
    </div>
  )
}
