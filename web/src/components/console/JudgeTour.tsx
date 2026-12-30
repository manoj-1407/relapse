import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Loader2, Pause, Play, RefreshCw, ShieldCheck, Sparkles, X } from 'lucide-react'
import { api, streamScenarioJob, type ScenarioJobSnapshot } from '../../lib/api'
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
  /** Which API surface the step reads. */
  kind: 'scenario' | 'redteam' | 'lessons' | 'proof'
  /** Scenario id for `kind: 'scenario'` steps (runs as a resumable job). */
  scenarioId?: 'migration' | 'onboarding'
}

const STEPS: TourStep[] = [
  {
    title: 'A fix stops working',
    caption:
      'First, the v2 migration: a remediation that worked on v1 quietly stops working on v2. Watch the stateless agent compared with the memory-backed one.',
    dwellMs: 7000,
    kind: 'scenario',
    scenarioId: 'migration',
  },
  {
    title: 'A week of on-call',
    caption:
      'Twenty incidents across six services. With no memory, the same failed fixes return. With Relapse, a failed fix is blocked the moment it is verified.',
    dwellMs: 7000,
    kind: 'scenario',
    scenarioId: 'onboarding',
  },
  {
    title: 'Poisoned note rejected',
    caption:
      'A postmortem note tries to ban a working fix and promote an unproven one. The note is an assertion, never evidence — the guard refuses both, and the guard itself is attacked.',
    dwellMs: 9000,
    kind: 'redteam',
  },
  {
    title: 'Reflect',
    caption: 'Everything retained is reflected across: what works, what fails, and where the team should look next.',
    dwellMs: 7000,
    kind: 'lessons',
  },
  {
    title: 'Live proof',
    caption:
      'Finally, the receipt: which memory backend this deployment actually runs on, straight from the backend itself.',
    dwellMs: 8000,
    kind: 'proof',
  },
]

/** Survives a reload: the current step and the ids of running scenario jobs. */
const STORAGE_KEY = 'relapse:judge-tour:v1'
/** Bounded retries for transient failures. Never used to skip a step. */
const MAX_ATTEMPTS = 3
const POLL_INTERVAL_MS = 2_000
const SCENARIO_WAIT_LIMIT_MS = 10 * 60_000

interface PersistedTour {
  started: boolean
  index: number
  jobs: Record<string, string>
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const backoffDelay = (attempt: number): number => Math.round(800 * 2 ** attempt * (0.5 + Math.random() * 0.5))
const isNotRetryable = (message: string): boolean => /^(400|401|403|404|409|413|422|429)\b/.test(message.trim())

function loadPersisted(): PersistedTour | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const data = JSON.parse(raw) as Partial<PersistedTour>
    if (!data.started || typeof data.index !== 'number' || data.index < 0 || data.index >= STEPS.length) return null
    const jobs: Record<string, string> = {}
    if (data.jobs && typeof data.jobs === 'object') {
      for (const [key, value] of Object.entries(data.jobs)) if (typeof value === 'string') jobs[key] = value
    }
    return { started: true, index: data.index, jobs }
  } catch {
    return null
  }
}

function savePersisted(value: PersistedTour | null): void {
  if (typeof window === 'undefined') return
  try {
    if (value) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
    else window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* storage may be unavailable (private mode); the tour still works in memory */
  }
}

/**
 * Judge mode: a hands-free guided story driven entirely by real API calls.
 * Renders as a full-screen page (not an overlay) so the content behind it
 * never bleeds through.
 *
 * Reliability rules:
 * - Scenario steps run as server-side jobs with streamed progress. They are
 *   never cut off by a short client timeout and resume after a page reload.
 * - A failed step shows a real error and a Retry button. It is never silently
 *   skipped or reported as passed. Bounded backoff retries cover transient
 *   failures only (network, timeout, 5xx).
 * - Independent scenario jobs start together, so the tour does not wait for
 *   them one after another.
 */
export function JudgeTour({ onClose }: { onClose: () => void }) {
  const reduced = usePrefersReducedMotion()
  const [initial] = useState(() => loadPersisted())
  const [index, setIndex] = useState(initial?.index ?? 0)
  const [started, setStarted] = useState(initial?.started ?? false)
  const [run, setRun] = useState<StepRun | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(initial?.started ?? false)
  const [progress, setProgress] = useState<ScenarioJobSnapshot | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [paused, setPaused] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [jobVersion, setJobVersion] = useState(0)
  const timer = useRef<number | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const closeRef = useRef<() => void>(() => {})
  const nextRef = useRef<() => void>(() => {})
  const prevRef = useRef<() => void>(() => {})
  const dialog = useRef<HTMLDivElement | null>(null)
  const runToken = useRef(0)
  const cache = useRef<Map<number, StepRun>>(new Map())
  const jobIds = useRef<Record<string, string>>(initial?.jobs ?? {})
  const jobStarts = useRef<Map<number, Promise<ScenarioJobSnapshot>>>(new Map())
  const indexRef = useRef(index)
  indexRef.current = index

  const persistJobs = useCallback((nextIndex = indexRef.current, keepStarted = true) => {
    if (!keepStarted) return
    savePersisted({ started: true, index: nextIndex, jobs: { ...jobIds.current } })
  }, [])

  const startScenarioJobFor = useCallback((stepIndex: number): Promise<ScenarioJobSnapshot> => {
    const stepDef = STEPS[stepIndex]
    if (!stepDef?.scenarioId) return Promise.reject(new Error('This step is not a scenario.'))
    const pending = jobStarts.current.get(stepIndex)
    if (pending) return pending
    const request = api
      .startScenarioJob(stepDef.scenarioId)
      .then((snapshot) => {
        jobIds.current[stepIndex] = snapshot.id
        persistJobs()
        setJobVersion((value) => value + 1)
        return snapshot
      })
      .finally(() => {
        jobStarts.current.delete(stepIndex)
      })
    jobStarts.current.set(stepIndex, request)
    return request
  }, [persistJobs])

  // Start both scenario jobs as soon as the story starts. They run in parallel
  // on the server; each step still shows its own result when reached.
  useEffect(() => {
    if (!started) return
    for (const [stepIndex, entry] of STEPS.entries()) {
      if (!entry.scenarioId || jobIds.current[stepIndex]) continue
      void startScenarioJobFor(stepIndex).catch(() => {
        /* the step itself retries and shows the real error if it still fails */
      })
    }
  }, [started, startScenarioJobFor])

  const followJob = useCallback(async (
    jobId: string,
    signal: AbortSignal,
    onProgress: (snapshot: ScenarioJobSnapshot) => void,
  ): Promise<ScenarioJobSnapshot> => {
    let terminal: ScenarioJobSnapshot | null = null
    let streamError: unknown = null
    try {
      await streamScenarioJob(
        jobId,
        {
          onProgress: (snapshot) => {
            if (!signal.aborted) onProgress(snapshot)
          },
          onDone: (snapshot) => {
            terminal = snapshot
          },
          onError: (message) => {
            streamError = new Error(message)
          },
        },
        signal,
      )
    } catch (cause) {
      if (signal.aborted) throw cause
      streamError = streamError ?? cause
    }
    if (terminal) return terminal
    // The stream closed or failed; the job is still running server-side. Poll
    // it directly until it finishes, the error is real, or the cap is reached.
    const deadline = Date.now() + SCENARIO_WAIT_LIMIT_MS
    while (!signal.aborted) {
      if (Date.now() > deadline) {
        throw new Error('The scenario is still running after 10 minutes. Retry later — its progress is kept on the server.')
      }
      let snapshot: ScenarioJobSnapshot | null = null
      try {
        snapshot = await api.scenarioJob(jobId)
      } catch (cause) {
        if (cause instanceof Error && /^404\b/.test(cause.message)) throw cause
      }
      if (snapshot) {
        onProgress(snapshot)
        if (snapshot.state === 'done') return snapshot
        if (snapshot.state === 'error') throw new Error(snapshot.error ?? (streamError instanceof Error ? streamError.message : 'The scenario job failed.'))
      }
      await sleep(POLL_INTERVAL_MS)
    }
    throw new Error('Cancelled.')
  }, [])

  const runStep = useCallback(async (
    stepIndex: number,
    stepDef: TourStep,
    signal: AbortSignal,
    onProgress: (snapshot: ScenarioJobSnapshot) => void,
  ): Promise<StepRun> => {
    if (stepDef.kind === 'scenario') {
      // Reattach to the job for this step when one already exists.
      const existing = jobIds.current[stepIndex]
      if (existing) {
        let snapshot: ScenarioJobSnapshot | null = null
        try {
          snapshot = await api.scenarioJob(existing)
        } catch (cause) {
          if (signal.aborted) throw cause
          // 404: the job expired. Start a fresh one below.
        }
        if (snapshot?.state === 'done' && snapshot.result) return { kind: 'scenario', data: snapshot.result }
        if (snapshot?.state === 'running') {
          onProgress(snapshot)
          const done = await followJob(existing, signal, onProgress)
          if (done.result) return { kind: 'scenario', data: done.result }
          throw new Error('The scenario finished without a result.')
        }
        // Failed or missing job: forget it and start a fresh run.
        delete jobIds.current[stepIndex]
        persistJobs()
        setJobVersion((value) => value + 1)
      }
      const created = await startScenarioJobFor(stepIndex)
      if (signal.aborted) throw new Error('Cancelled.')
      onProgress(created)
      if (created.state === 'done' && created.result) return { kind: 'scenario', data: created.result }
      if (created.state === 'error') throw new Error(created.error ?? 'The scenario job failed.')
      const done = await followJob(created.id, signal, onProgress)
      if (!done.result) throw new Error('The scenario finished without a result.')
      return { kind: 'scenario', data: done.result }
    }
    if (stepDef.kind === 'redteam') {
      const data = await api.redteam({ serviceId: 'checkout-api', signatureId: 'db-pool-exhaustion', version: 'v1' })
      if (signal.aborted) throw new Error('Cancelled.')
      return { kind: 'redteam', data }
    }
    if (stepDef.kind === 'lessons') {
      const data = await api.lessons()
      if (signal.aborted) throw new Error('Cancelled.')
      return { kind: 'lessons', data }
    }
    const data = await api.proof()
    if (signal.aborted) throw new Error('Cancelled.')
    return { kind: 'proof', data }
  }, [followJob, persistJobs, startScenarioJobFor])

  const execute = useCallback(async (stepIndex: number) => {
    const stepDef = STEPS[stepIndex]
    if (!stepDef) return
    const token = ++runToken.current
    abortRef.current?.abort()
    const cached = cache.current.get(stepIndex)
    if (cached) {
      setRun(cached)
      setError(null)
      setLoading(false)
      setProgress(null)
      setElapsed(0)
      return
    }
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    setError(null)
    setRun(null)
    setProgress(null)
    setElapsed(0)
    const startedAt = Date.now()
    const tick = window.setInterval(() => {
      if (token === runToken.current) setElapsed(Math.floor((Date.now() - startedAt) / 1000))
    }, 1000)
    let retries = 0
    try {
      for (;;) {
        try {
          const result = await runStep(stepIndex, stepDef, controller.signal, (snapshot) => {
            if (token === runToken.current) setProgress(snapshot)
          })
          if (token !== runToken.current) return
          cache.current.set(stepIndex, result)
          setRun(result)
          return
        } catch (cause: unknown) {
          if (controller.signal.aborted || token !== runToken.current) return
          const message = cause instanceof Error ? cause.message : 'This step could not reach the API.'
          if (!isNotRetryable(message) && retries < MAX_ATTEMPTS - 1) {
            retries += 1
            setProgress(null)
            await sleep(backoffDelay(retries - 1))
            if (controller.signal.aborted || token !== runToken.current) return
            continue
          }
          setError(message)
          return
        }
      }
    } finally {
      window.clearInterval(tick)
      if (token === runToken.current) setLoading(false)
    }
  }, [runStep])

  // Load the current step whenever it changes, the story starts, or Retry is pressed.
  useEffect(() => {
    if (!started) return
    void execute(index)
  }, [index, started, attempt, execute])

  useEffect(() => () => {
    abortRef.current?.abort()
  }, [])

  // Persist the current step so a reload resumes where the visitor left off.
  useEffect(() => {
    if (!started) return
    savePersisted({ started: true, index, jobs: { ...jobIds.current } })
  }, [started, index, jobVersion])

  const step = STEPS[index]
  const last = index === STEPS.length - 1

  // Auto-advance only after a step has loaded successfully. Errors hold the
  // tour on the failed step until the visitor retries or moves on explicitly.
  useEffect(() => {
    if (!started || paused || loading || error || !run || reduced || last || !step) return
    timer.current = window.setTimeout(() => setIndex((value) => Math.min(value + 1, STEPS.length - 1)), step.dwellMs)
    return () => {
      if (timer.current) window.clearTimeout(timer.current)
    }
  }, [started, paused, loading, error, reduced, last, step, index, run])

  const close = useCallback(() => {
    abortRef.current?.abort()
    savePersisted(null)
    onClose()
  }, [onClose])

  const enterConsole = useCallback(() => {
    abortRef.current?.abort()
    savePersisted(null)
    navigate('/console')
  }, [])

  const next = useCallback(() => setIndex((value) => Math.min(value + 1, STEPS.length - 1)), [])
  const prev = useCallback(() => setIndex((value) => Math.max(value - 1, 0)), [])
  const startFresh = useCallback(() => {
    abortRef.current?.abort()
    cache.current.clear()
    jobIds.current = {}
    jobStarts.current.clear()
    setRun(null)
    setError(null)
    setProgress(null)
    setElapsed(0)
    setPaused(false)
    setIndex(0)
    setAttempt(0)
    setJobVersion((value) => value + 1)
    setStarted(true)
  }, [])
  const retry = useCallback(() => setAttempt((value) => value + 1), [])

  closeRef.current = close
  nextRef.current = next
  prevRef.current = prev

  useEffect(() => {
    dialog.current?.focus()
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current()
      else if (event.key === 'ArrowRight') nextRef.current()
      else if (event.key === 'ArrowLeft') prevRef.current()
      else if (event.key === ' ') {
        event.preventDefault()
        setPaused((value) => !value)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const progressPct = ((index + (loading ? 0 : 1)) / STEPS.length) * 100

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
            <div className="eyebrow">JUDGE MODE · GUIDED STORY</div>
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
            style={{ width: `${progressPct}%` }}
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
                <p className="mt-4 text-[11.5px] text-faint">
                  Scenario steps run on the server and stream live progress. If a call fails, the tour shows the real error and lets you retry — it never skips silently.
                </p>
                <p className="mt-1 text-[11.5px] text-faint">Use ← → arrow keys to navigate, Space to pause, Esc to exit.</p>
              </div>
            ) : (
              <StepBody
                loading={loading}
                elapsed={elapsed}
                progress={progress}
                run={run}
                error={error}
                onRetry={retry}
                onContinue={last ? undefined : next}
              />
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
              <button type="button" className="btn btn-sm btn-primary" onClick={startFresh}>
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

function StepBody({
  loading,
  elapsed,
  progress,
  run,
  error,
  onRetry,
  onContinue,
}: {
  loading: boolean
  elapsed: number
  progress: ScenarioJobSnapshot | null
  run: StepRun | null
  error: string | null
  onRetry: () => void
  onContinue?: () => void
}) {
  if (loading) {
    const phase = progress?.progress
    return (
      <div className="flex flex-col items-center gap-4 py-8">
        <div className="grid h-14 w-14 place-items-center rounded-2xl bg-[var(--brand-bg)]">
          <Loader2 size={26} className="animate-spin text-[var(--brand-2)]" />
        </div>
        <p className="text-[12.5px] text-muted" aria-live="polite">
          Running this step against the live API
          {elapsed > 0 && <span className="ml-1 font-mono text-[11px] text-faint">({elapsed}s)</span>}
          …
        </p>
        {phase && (
          <div className="w-full max-w-sm" role="status" aria-label="Scenario progress">
            <div className="flex items-center justify-between text-[11.5px] text-muted">
              <span>{phase.phase === 'without-memory' ? 'Without memory' : 'With Relapse'}</span>
              <span className="mono">{phase.completed} / {phase.total}</span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--panel-3)]">
              <div
                className="h-full bg-[var(--brand-2)] transition-all duration-300"
                style={{ width: `${Math.max(4, (phase.completed / Math.max(1, phase.total)) * 100)}%` }}
              />
            </div>
            {phase.signatureId && (
              <p className="mt-1.5 text-[11px] text-faint">
                Last incident: {phase.serviceId} · {phase.signatureId} · {phase.version}
              </p>
            )}
            <p className="mt-1 text-[11px] text-faint">
              Both agents run in parallel on the server. Progress is saved — reloading this page resumes the step.
            </p>
          </div>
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
        <p className="mt-1 text-[11px] text-faint">This step has no result yet. It was not counted as passed.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="btn btn-sm btn-primary" onClick={onRetry}>
            <RefreshCw size={13} /> Retry this step
          </button>
          {onContinue && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={onContinue}>
              Go to next step without it <ArrowRight size={13} />
            </button>
          )}
        </div>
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
