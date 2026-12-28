import { useEffect, useMemo, useRef, useState } from 'react'
import { Activity, ArrowRight, BrainCircuit, CircleHelp, Clock3, Link2, Loader2, Play, RotateCcw, Send, ShieldCheck, Sparkles, X, Zap } from 'lucide-react'
import { api, streamIncident } from '../../lib/api'
import { useApp } from '../../lib/app-context'
import { cn, mins } from '../../lib/format'
import type { IncidentResult, Metrics } from '../../lib/types'
import { DecisionCard } from './Decision'
import { MetricsBoard } from './MetricsBoard'
import { Panel, Pill } from '../ui/Primitives'
import { SkeletonCard } from '../ui/Skeleton'

const STAGES = [{ key: 'ingest', label: 'Receive' }, { key: 'queued', label: 'Queued' }, { key: 'stateless', label: 'Baseline' }, { key: 'recall', label: 'Recall' }, { key: 'on', label: 'Decide' }]

interface SharedSpec { serviceId: string; signatureId: string; version: string }

/** Read the `?incident=service~signature~version` share link, if one is present. */
function readShared(): SharedSpec | null {
  if (typeof window === 'undefined') return null
  const raw = new URLSearchParams(window.location.search).get('incident')
  if (!raw) return null
  const [serviceId, signatureId, version] = raw.split('~')
  return serviceId && signatureId && version ? { serviceId, signatureId, version } : null
}

export function Simulator({ onCommitted, onReset }: { onCommitted: () => void; onReset: () => Promise<void> }) {
  const { catalog } = useApp()
  const [shared, setShared] = useState<SharedSpec | null>(() => readShared())
  const [sharedMissing, setSharedMissing] = useState(false)
  const [serviceId, setServiceId] = useState(shared?.serviceId ?? 'checkout-api')
  const [signatureId, setSignatureId] = useState(shared?.signatureId ?? 'db-pool-exhaustion')
  const [version, setVersion] = useState(shared?.version ?? 'v1')
  const [stage, setStage] = useState('idle')
  const [off, setOff] = useState<IncidentResult | null>(null)
  const [on, setOn] = useState<IncidentResult | null>(null)
  const [history, setHistory] = useState<IncidentResult[]>([])
  const [metrics, setMetrics] = useState<Metrics | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    let active = true
    api.session().then((session) => {
      if (!active) return
      setHistory(session.results)
      setMetrics(session.metrics)
      // A shared link is read-only: prefer the matching trace from this
      // sandbox's own history over whatever the newest run happened to be.
      const match = shared
        ? [...session.results].reverse().find((r) => r.incident.serviceId === shared.serviceId && r.incident.signatureId === shared.signatureId && r.incident.version === shared.version)
        : undefined
      const latest = match ?? session.results.at(-1)
      if (latest) { setOn(latest); setStage('done') }
      if (shared && !match) setSharedMissing(true)
    }).catch((e: unknown) => { if (active) setError(e instanceof Error ? e.message : String(e)) })
    return () => { active = false }
  }, [shared])

  const clearShared = () => {
    const url = new URL(window.location.href)
    url.searchParams.delete('incident')
    window.history.replaceState({}, '', url.pathname + url.search)
    setShared(null)
    setSharedMissing(false)
  }

  const labelOf = useMemo(() => {
    const map = new Map<string, string>()
    catalog?.actions.forEach((a) => map.set(a.id, a.label))
    return (id: string) => map.get(id) ?? id
  }, [catalog])

  const signatures = useMemo(() => {
    const svc = catalog?.services.find((s) => s.id === serviceId)
    const ids = svc?.signatures ?? catalog?.signatures.map((s) => s.id) ?? []
    return (catalog?.signatures ?? []).filter((s) => ids.includes(s.id))
  }, [catalog, serviceId])

  const fire = async (times = 1) => {
    if (busy) return
    setBusy(true)
    setError(null)
    const controller = new AbortController()
    abortRef.current = controller
    const timeout = window.setTimeout(() => controller.abort(), 60_000)
    try {
      for (let i = 0; i < times; i++) {
        setStage('ingest'); setOff(null); setOn(null)
        await streamIncident({ serviceId, signatureId, version }, {
          onStage: (p) => setStage(p.stage),
          onOff: (r) => { setOff(r); setStage('on') },
          onOn: (r) => { setOn(r); setHistory((h) => [...h, r]) },
          onDone: (p) => setMetrics(p.metrics),
          onError: (p) => setError(p.message),
        }, controller.signal)
      }
      setStage('done')
    } catch (e: unknown) {
      if (e instanceof DOMException && e.name === 'AbortError') setError('Incident processing timed out after 60 seconds. The server may have saved the result; refresh the session before retrying.')
      else setError(e instanceof Error ? e.message : String(e))
    } finally {
      window.clearTimeout(timeout)
      if (abortRef.current === controller) abortRef.current = null
      setBusy(false)
      onCommitted()
    }
  }

  const reset = async () => {
    if (busy) return
    setError(null)
    try {
      await onReset()
      setHistory([]); setMetrics(null); setOff(null); setOn(null); setStage('idle')
    } catch (e: unknown) { setError(e instanceof Error ? e.message : String(e)) }
  }

  const showSkeleton = busy && (!off || !on)
  const selectedSignature = signatures.find((s) => s.id === signatureId)

  return <div className="flex flex-col gap-5">
    {shared && <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--stroke-2)] bg-[var(--panel)] px-3 py-2.5 text-[11.5px] text-muted">
      <Link2 size={13} className="flex-none text-[var(--brand-2)]" />
      <span>Shared decision trace · <b className="font-medium text-[var(--fg)]">{shared.serviceId}</b> · {shared.signatureId} · <span className="num">{shared.version}</span></span>
      <span className="text-faint">{sharedMissing ? 'No matching run in this sandbox yet — run the incident below to regenerate the trace.' : 'Read-only view from your own sandbox memory.'}</span>
      <button type="button" className="btn btn-sm ml-auto" onClick={clearShared}><X size={12} /> Clear</button>
    </div>}
    <Panel glass="glass-2" className="overflow-hidden" title={<span className="flex items-center gap-2">Incident input <Pill tone="brand">Step 01</Pill></span>} subtitle="Configure one incident. Relapse and the stateless baseline receive the same input, making the comparison controlled." icon={<Zap size={15} />} actions={<button type="button" className="btn btn-sm btn-ghost" disabled={busy} onClick={() => void reset()}><RotateCcw size={13} /> Reset session</button>}>
      <div className="grid gap-4 lg:grid-cols-[1fr_1.25fr_.7fr]">
        <Field label="Service" hint="Where the incident occurs">
          <select className="select min-h-[43px] w-full" value={serviceId} onChange={(e) => { const id = e.target.value; setServiceId(id); const svc = catalog?.services.find((s) => s.id === id); if (svc?.signatures[0]) setSignatureId(svc.signatures[0]) }}>
            {catalog?.services.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.tier}</option>)}
          </select>
        </Field>
        <Field label="Failure signature" hint={selectedSignature?.severity ? `Severity: ${selectedSignature.severity}` : 'Failure pattern to reproduce'}>
          <select className="select min-h-[43px] w-full" value={signatureId} onChange={(e) => setSignatureId(e.target.value)}>
            {signatures.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
        </Field>
        <Field label="Service version" hint="Evidence is version-aware">
          <select className="select min-h-[43px] w-full" value={version} onChange={(e) => setVersion(e.target.value)}>
            {(catalog?.versions ?? ['v1', 'v2', 'v3']).map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        </Field>
      </div>
      <div className="mt-5 flex flex-col gap-3 border-t border-[var(--stroke)] pt-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5 text-[11.5px] leading-relaxed text-faint"><CircleHelp size={15} className="mt-0.5 flex-none text-[var(--brand-2)]" /><span>For the clearest demonstration, fire the same incident more than once. The first run creates experience; later runs can use it.</span></div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn h-11 px-5" onClick={() => void fire(3)} disabled={busy} title="Run the same incident three times"><Send size={14} /> Run ×3</button>
          <button type="button" className="btn btn-primary h-11 px-6" onClick={() => void fire(1)} disabled={busy}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} fill="currentColor" />}{busy ? 'Processing incident…' : 'Run comparison'}<ArrowRight size={14} /></button>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--stroke)] bg-[var(--panel)] px-3 py-3">
        <Stepper stage={stage} busy={busy} />
        <span className="num text-[10px] text-faint">{busy ? 'STREAMING DECISION EVENTS' : stage === 'done' ? 'LATEST RUN COMPLETE' : 'READY FOR INPUT'}</span>
      </div>
      {error && <div role="alert" className="mt-3 rounded-xl border border-[color-mix(in_oklab,var(--bad)_35%,transparent)] bg-[var(--bad-bg)] px-3 py-2.5 text-[12px] text-[var(--bad)]">{error}</div>}
    </Panel>

    <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
      <div><div className="eyebrow">DECISION COMPARISON / STEP 02</div><h2 className="mt-1 text-[20px] font-semibold tracking-tight">Two agents. One incident.</h2><p className="mt-1 text-[12px] text-dim">Compare the action selected, the evidence used and the observed outcome.</p></div>
      {on && <Pill tone={on.paged ? 'warn' : on.ok ? 'ok' : 'bad'} dot>{on.paged ? 'Human escalation' : on.ok ? 'Relapse resolved' : 'Relapse missed'}</Pill>}
    </div>
    <div className="grid gap-4 xl:grid-cols-2">
      {showSkeleton ? <><SkeletonCard lines={6} /><SkeletonCard lines={6} /></> : <>{off ? <DecisionCard result={off} mode="off" labelOf={labelOf} /> : <EmptyCard mode="off" />} {on ? <DecisionCard result={on} mode="on" labelOf={labelOf} /> : <EmptyCard mode="on" />}</>}
    </div>
    {metrics && <><div className="flex items-center gap-2 pt-2"><Activity size={15} className="text-[var(--brand-2)]" /><h2 className="text-[17px] font-semibold">Session observability</h2><span className="text-[11px] text-faint">Aggregated from this console session</span></div><MetricsBoard metrics={metrics} history={history} /></>}
    {history.length > 0 && <Panel title="Incident history" subtitle="Select a previous Relapse result to inspect its decision details." icon={<Clock3 size={15} />} actions={<Pill>{history.length} recorded</Pill>}>
      <div className="scroll-x"><table className="w-full min-w-[620px] border-collapse text-[12px]"><thead><tr className="text-left text-[10px] uppercase tracking-wider text-faint"><th className="py-2 pr-3 font-medium">Run</th><th className="py-2 pr-3 font-medium">Service / version</th><th className="py-2 pr-3 font-medium">Failure</th><th className="py-2 pr-3 font-medium">Action</th><th className="py-2 pr-3 font-medium">Decision source</th><th className="py-2 pr-3 font-medium">Outcome</th><th className="py-2 text-right font-medium">MTTR</th></tr></thead><tbody>{[...history].reverse().slice(0, 40).map((r) => <tr key={`${r.index}-${r.incident.serviceId}-${r.decision.action}`} className="cursor-pointer border-t border-[var(--stroke)] transition-colors hover:bg-[var(--panel-2)]" onClick={() => { setOff(null); setOn(r) }}><td className="num py-2.5 pr-3 text-dim">#{r.index}</td><td className="py-2.5 pr-3 font-medium">{r.incident.serviceId} <span className="text-faint">· {r.incident.version}</span></td><td className="py-2.5 pr-3 text-muted">{r.incident.signatureId}</td><td className="py-2.5 pr-3">{labelOf(r.decision.action)}</td><td className="py-2.5 pr-3"><Pill tone={r.decision.source === 'memory' ? 'ok' : r.decision.source === 'transfer' ? 'brand' : 'muted'}>{r.decision.source}</Pill></td><td className="py-2.5 pr-3"><Pill tone={r.ok ? 'ok' : r.paged ? 'warn' : 'bad'}>{r.ok ? 'Resolved' : r.paged ? 'Paged' : 'Wrong fix'}</Pill></td><td className="num py-2.5 text-right">{mins(r.mttrMin)}</td></tr>)}</tbody></table></div>
    </Panel>}
    <div className="rounded-xl border border-[var(--stroke)] bg-[var(--panel)] px-4 py-3"><div className="flex items-center gap-2 text-[11px] font-semibold text-muted"><ShieldCheck size={14} className="text-[var(--ok)]" /> WHAT THIS DEMO DOES</div><p className="mt-1.5 text-[11.5px] leading-relaxed text-faint">The simulator evaluates decisions against controlled synthetic incidents. It demonstrates memory-aware decision behaviour; it does not execute remediation against live infrastructure.</p></div>
  </div>
}

function Field({ label, hint, children }: { label: string; hint: string; children: React.ReactNode }) {
  return <label className="flex min-w-0 flex-col gap-2"><span className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted"><span>{label}</span><span className="normal-case tracking-normal text-faint">{hint}</span></span>{children}</label>
}

function EmptyCard({ mode }: { mode: 'off' | 'on' }) {
  const memory = mode === 'on'
  return <div className="glass flex min-h-[250px] flex-col items-center justify-center rounded-2xl px-6 py-9 text-center">
    <div className={cn('mb-4 grid h-12 w-12 place-items-center rounded-2xl border', memory ? 'border-[color-mix(in_oklab,var(--brand-2)_30%,transparent)] bg-[var(--brand-bg)] text-[var(--brand-2)]' : 'border-[var(--stroke-2)] bg-[var(--panel-2)] text-muted')}>{memory ? <BrainCircuit size={20} /> : <Activity size={20} />}</div>
    <div className="text-[14px] font-semibold">{memory ? 'Relapse · memory-backed' : 'Stateless baseline'}</div>
    <p className="mt-1.5 max-w-[34ch] text-[12px] leading-relaxed text-dim">{memory ? 'Will recall relevant incident history, apply evidence rules and choose an allowed action.' : 'Will decide without access to previous incident outcomes.'}</p>
    <div className="mt-4 flex items-center gap-1.5 text-[10px] text-faint"><Sparkles size={11} /> Waiting for incident input</div>
  </div>
}

function Stepper({ stage, busy }: { stage: string; busy: boolean }) {
  const activeIdx = STAGES.findIndex((s) => s.key === stage)
  return <div className="flex flex-wrap items-center gap-1.5">{STAGES.map((s, i) => {
    const done = stage === 'done' || (activeIdx > i && activeIdx !== -1 && activeIdx !== 0)
    const active = activeIdx === i && busy
    return <div key={s.key} className="flex items-center gap-1.5"><span className={cn('flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[10.5px] font-semibold', active ? 'border-[color-mix(in_oklab,var(--brand-2)_50%,transparent)] bg-[var(--brand-bg)] text-[var(--brand-2)]' : done ? 'border-[color-mix(in_oklab,var(--ok)_40%,transparent)] bg-[var(--ok-bg)] text-[var(--ok)]' : 'border-[var(--stroke)] text-faint')}>{active && <Loader2 size={10} className="animate-spin" />}{done && !active ? '✓ ' : ''}{s.label}</span>{i < STAGES.length - 1 && <ArrowRight size={11} className="text-faint" />}</div>
  })}</div>
}
