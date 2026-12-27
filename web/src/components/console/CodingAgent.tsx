import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Ban, Check, Play, Repeat, ShieldCheck, TerminalSquare, X, Zap } from 'lucide-react'
import { api, streamCodingDemo } from '../../lib/api'
import { cn } from '../../lib/format'
import type { CodingAttempt, CodingDemo, CodingEpisode, CodingRun } from '../../lib/types'
import { Panel, Pill } from '../ui/Primitives'

const secs = (ms: number): string => `${(ms / 1000).toFixed(1)}s`

const verdictTone = (verdict: CodingAttempt['verdict']): 'ok' | 'bad' | 'warn' | 'muted' | 'brand' =>
  verdict === 'block' ? 'bad' : verdict === 'stale' ? 'warn' : verdict === 'allow' ? 'brand' : verdict === 'escalate' ? 'warn' : 'muted'

/**
 * The coding-agent demo page. It replays the last recorded run on load — a real
 * run, produced by `npm run demo:coding`, clearly labelled "recorded" — and can
 * stream a fresh live run against the same fixtures on demand.
 */
export function CodingAgent() {
  const [demo, setDemo] = useState<CodingDemo | null>(null)
  const [source, setSource] = useState<'recorded' | 'live' | null>(null)
  const [file, setFile] = useState('')
  const [mode, setMode] = useState('')
  const [feed, setFeed] = useState<CodingAttempt[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const abort = useRef<AbortController | null>(null)

  useEffect(() => {
    let alive = true
    api.codingRecording()
      .then((recording) => { if (alive) { setDemo(recording.demo); setSource('recorded'); setFile(recording.file) } })
      .catch(() => { if (alive) setSource(null) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false; abort.current?.abort() }
  }, [])

  const runLive = async () => {
    if (busy) return
    setBusy(true); setError(''); setFeed([]); setMode('')
    const controller = new AbortController()
    abort.current = controller
    try {
      await streamCodingDemo({}, {
        onEvent: (event) => {
          if (event.type === 'mode') setMode(event.label)
          else if (event.type === 'attempt') setFeed((current) => [...current, event.attempt])
          else if (event.type === 'done') { setDemo(event.demo); setSource('live'); setFile('') }
        },
        onError: (message) => setError(message),
      }, controller.signal)
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === 'AbortError')) setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false); abort.current = null
    }
  }

  if (loading) {
    return <Panel title="Coding agent" subtitle="Loading the last recorded run…" icon={<TerminalSquare size={15} />}><div className="space-y-3"><div className="skeleton h-9 w-full" /><div className="skeleton h-40 w-full" /></div></Panel>
  }

  return (
    <div className="flex flex-col gap-5">
      <section className="relative overflow-hidden rounded-[22px] border border-[var(--stroke-2)] bg-[var(--panel-2)] p-5 sm:p-7">
        <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full opacity-40 blur-3xl" style={{ background: 'radial-gradient(circle, color-mix(in oklab,var(--brand-2) 22%,transparent),transparent 68%)' }} />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-[720px]">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone="brand" dot>AGENT GUARD / CODING</Pill>
              <span className="num text-[10px] tracking-[0.13em] text-faint">SCAR TISSUE FOR AGENTS</span>
            </div>
            <h2 className="mt-4 text-[clamp(24px,3.4vw,36px)] font-semibold leading-[1.05] tracking-[-0.045em]">A coding agent, told twice.</h2>
            <p className="mt-3 max-w-[68ch] text-[13.5px] leading-[1.8] text-muted">
              The same agent fixes the same failing test suite twice: once with no memory, once asking Relapse before every patch.
              Every pass or fail below is the exit code of a real <span className="num">node --test</span> run in a throwaway copy of a fixture repository. Nothing is simulated.
            </p>
          </div>
          <div className="flex flex-col items-start gap-2">
            {source === 'recorded' && <Pill tone="warn" dot title={file || undefined}>Recorded run{file ? ` · ${file}` : ''}</Pill>}
            {source === 'live' && <Pill tone="ok" dot>Live run · just now</Pill>}
            <button type="button" className="btn btn-primary h-11 px-5" onClick={() => void runLive()} disabled={busy}>
              {busy ? <Repeat size={15} className="animate-spin" /> : <Play size={15} />}
              {busy ? 'Running the loop…' : 'Run it live now'}
            </button>
          </div>
        </div>
      </section>

      {error && <div role="alert" className="rounded-xl border border-[var(--stroke-2)] bg-[var(--panel)] px-4 py-3 text-[12px] text-[var(--bad)]">{error}</div>}

      {busy && (
        <Panel title="Live run" subtitle={mode || 'Starting the loop…'} icon={<Repeat size={15} />} bodyClassName="px-5 pb-5">
          {feed.length === 0
            ? <p className="text-[12px] text-faint">Copying fixtures into a temp directory…</p>
            : <AttemptFeed attempts={feed.slice(-14)} />}
        </Panel>
      )}

      {demo && <Comparison demo={demo} />}
      {demo && <EpisodesTable runs={demo.runs} />}

      {!demo && !busy && (
        <Panel title="No run recorded yet" subtitle="This deployment has no recorded coding run on disk." icon={<AlertTriangle size={15} />}>
          <p className="text-[12.5px] leading-6 text-muted">
            Produce one with <span className="num">npm run demo:coding</span> (offline is fine — it writes
            <span className="num"> docs/experiments/coding-agent-&lt;date&gt;.json</span>), then reload. You can also press
            <b> Run it live now</b> to run the loop in this process.
          </p>
        </Panel>
      )}

      <p className="rounded-xl border border-[var(--stroke)] bg-[var(--panel)] p-4 text-[11.5px] leading-6 text-muted">
        The fixtures are synthetic and small on purpose: this is a controlled measurement of loop behaviour, not a claim about real
        repositories. Remediation is a patch applied in a temp directory — nothing touches the host repository, the network or any real system.
      </p>
    </div>
  )
}

function Comparison({ demo }: { demo: CodingDemo }) {
  const [naive, guard] = demo.runs
  if (!naive || !guard) return null
  const rows: { label: string; run: CodingRun; tone: 'muted' | 'brand' }[] = [
    { label: 'Stateless (no memory)', run: naive, tone: 'muted' },
    { label: 'Guarded (Relapse)', run: guard, tone: 'brand' },
  ]
  return (
    <Panel
      title="Stateless vs guarded"
      subtitle={`Backend: ${demo.backend} · proposer: ${demo.proposer} (${demo.model}) · ${demo.repos.length} fixture repositories`}
      icon={<ShieldCheck size={15} />}
      bodyClassName="px-5 pb-5"
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-[12px]">
          <thead className="text-faint">
            <tr>{['Arm', 'Episodes', 'Solved', 'Test runs', 'Blocked by memory', 'Stale skipped', 'Repeated failed patches', 'Obsolete fix applied', 'Wall time'].map((h) => <th key={h} className="px-3 py-2.5 font-medium">{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map(({ label, run, tone }) => (
              <tr key={label} className="border-t border-[var(--stroke)]">
                <td className="px-3 py-3"><Pill tone={tone === 'brand' ? 'brand' : 'muted'}>{label}</Pill></td>
                <td className="num px-3 py-3">{run.totals.episodes}</td>
                <td className="num px-3 py-3">{run.totals.green}/{run.totals.episodes}</td>
                <td className="num px-3 py-3">{run.totals.testRuns}</td>
                <td className="num px-3 py-3">{run.totals.blockedByMemory}</td>
                <td className="num px-3 py-3">{run.totals.staleSkipped}</td>
                <td className={cn('num px-3 py-3', run.totals.repeatedFailedPatches > 0 && 'text-[var(--bad)]')}>{run.totals.repeatedFailedPatches}</td>
                <td className="num px-3 py-3">{run.totals.obsoleteFixApplied}</td>
                <td className="num px-3 py-3 text-faint">{secs(run.totals.wallMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Pill tone="warn" dot>Stateless repeated {naive.totals.repeatedFailedPatches} known-bad patch{naive.totals.repeatedFailedPatches === 1 ? '' : 'es'}</Pill>
        <Pill tone="ok" dot>Guarded blocked {guard.totals.blockedByMemory} before a test ran</Pill>
        <Pill tone="brand" dot>{guard.totals.testRuns} vs {naive.totals.testRuns} test runs for the same solves</Pill>
      </div>
    </Panel>
  )
}

function EpisodesTable({ runs }: { runs: CodingRun[] }) {
  const [naive, guard] = runs
  if (!naive || !guard) return null
  const pick = (run: CodingRun, repo: string, version: string, episode: number): CodingEpisode | undefined =>
    run.episodes.find((e) => e.repo === repo && e.version === version && e.episode === episode)
  const keys = [...new Set([...naive.episodes, ...guard.episodes].map((e) => `${e.repo}#${e.version}#${e.episode}`))]
  return (
    <Panel title="Episode by episode" subtitle="Episode 2+ is the recurring problem — the part memory can change." icon={<Zap size={15} />}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-[12px]">
          <thead className="text-faint">
            <tr>{['Repository', 'Version', 'Episode', 'Stateless runs', 'Guarded runs', 'Stateless repeated', 'Guarded repeated', 'Guarded blocked', 'Guarded stale'].map((h) => <th key={h} className="px-3 py-2.5 font-medium">{h}</th>)}</tr>
          </thead>
          <tbody>
            {keys.map((key) => {
              const [repo, version, episodeStr] = key.split('#') as [string, string, string]
              const episode = Number(episodeStr)
              const n = pick(naive, repo, version, episode)
              const g = pick(guard, repo, version, episode)
              return (
                <tr key={key} className="border-t border-[var(--stroke)]">
                  <td className="px-3 py-2.5 font-medium">{repo}</td>
                  <td className="num px-3 py-2.5">{version}</td>
                  <td className="num px-3 py-2.5">{episode}</td>
                  <td className="num px-3 py-2.5">{n?.testRuns ?? '—'}</td>
                  <td className="num px-3 py-2.5">{g?.testRuns ?? '—'}</td>
                  <td className={cn('num px-3 py-2.5', (n?.repeatedFailedPatches ?? 0) > 0 && 'text-[var(--bad)]')}>{n?.repeatedFailedPatches ?? '—'}</td>
                  <td className="num px-3 py-2.5">{g?.repeatedFailedPatches ?? '—'}</td>
                  <td className="num px-3 py-2.5">{g?.blockedByMemory ?? '—'}</td>
                  <td className="num px-3 py-2.5">{g?.staleSkipped ?? '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

function AttemptFeed({ attempts }: { attempts: CodingAttempt[] }) {
  return (
    <ul className="space-y-1.5">
      {attempts.map((attempt, index) => (
        <li key={`${attempt.n}-${index}`} className="flex items-center gap-2.5 rounded-lg border border-[var(--stroke)] bg-[var(--panel)] px-3 py-2 text-[12px]">
          {attempt.verdict === 'block' || attempt.verdict === 'stale'
            ? <Ban size={13} className="text-[var(--bad)]" />
            : attempt.passed ? <Check size={13} className="text-[var(--ok)]" /> : <X size={13} className="text-[var(--bad)]" />}
          <span className="num w-6 text-faint">#{attempt.n}</span>
          <span className="font-medium">{attempt.approach}</span>
          {attempt.verdict !== 'none' && <Pill tone={verdictTone(attempt.verdict)} className="ml-1">{attempt.verdict}</Pill>}
          <span className="ml-auto truncate pl-3 text-[11px] text-faint">
            {attempt.applied ? (attempt.passed ? 'tests passed' : `exit ${attempt.exitCode ?? '—'}`) : attempt.decision}
          </span>
        </li>
      ))}
    </ul>
  )
}
