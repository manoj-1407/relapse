import { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Play, RotateCcw, Send, Sparkles, Zap } from 'lucide-react'
import { api, streamIncident } from '../../lib/api'
import { useApp } from '../../lib/app-context'
import { cn, mins } from '../../lib/format'
import type { IncidentResult, Metrics } from '../../lib/types'
import { DecisionCard } from './Decision'
import { MetricsBoard } from './MetricsBoard'
import { Panel, Pill } from '../ui/Primitives'
import { SkeletonCard } from '../ui/Skeleton'

const STAGES = [
  { key: 'ingest', label: 'Ingest' },
  { key: 'stateless', label: 'Stateless' },
  { key: 'recall', label: 'Recall' },
  { key: 'on', label: 'Decide' },
]

export function Simulator({ onCommitted, onReset }: { onCommitted: () => void; onReset: () => Promise<void> }) {
  const { catalog } = useApp()
  const [serviceId, setServiceId] = useState('checkout-api')
  const [signatureId, setSignatureId] = useState('db-pool-exhaustion')
  const [version, setVersion] = useState('v1')

  const [stage, setStage] = useState<string>('idle')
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
      const latest = session.results.at(-1)
      if (latest) {
        setOn(latest)
        setStage('done')
      }
    }).catch((e: unknown) => {
      if (active) setError(e instanceof Error ? e.message : String(e))
    })
    return () => { active = false }
  }, [])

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
        setStage('ingest')
        setOff(null)
        setOn(null)
        await streamIncident(
          { serviceId, signatureId, version },
          {
            onStage: (p) => setStage(p.stage),
            onOff: (r) => {
              setOff(r)
              setStage('on')
            },
            onOn: (r) => {
              setOn(r)
              setHistory((h) => [...h, r])
            },
            onDone: (p) => setMetrics(p.metrics),
            onError: (p) => setError(p.message),
          },
          controller.signal,
        )
      }
      setStage('done')
    } catch (e: unknown) {
      if (e instanceof DOMException && e.name === 'AbortError') {
        setError('Incident processing timed out after 60 seconds. Your server-side result may still have been saved; refresh the session before retrying.')
      } else {
        setError(e instanceof Error ? e.message : String(e))
      }
    } finally {
      window.clearTimeout(timeout)
      if (abortRef.current === controller) abortRef.current = null
      setBusy(false)
      onCommitted()
    }
  }

  const showSkeleton = busy && (!off || !on)

  return (
    <div className="flex flex-col gap-5">
      {/* Composer */}
      <Panel
        glass="glass-2"
        title="Fire an incident"
        subtitle="Pick a service, a failure signature and the version it is running. The same incident is given to both agents."
        icon={<Zap size={15} />}
        actions={
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            disabled={busy}
            onClick={async () => {
              if (busy) return
              setError(null)
              try {
                await onReset()
                setHistory([])
                setMetrics(null)
                setOff(null)
                setOn(null)
                setStage('idle')
              } catch (e: unknown) {
                setError(e instanceof Error ? e.message : String(e))
              }
            }}
          >
            <RotateCcw size={13} /> Reset session
          </button>
        }
      >
        <div className="grid gap-3 sm:grid-cols-[1.1fr_1.4fr_auto_auto]">
          <label className="flex flex-col gap-1.5">
            <span className="text-[11px] uppercase tracking-wider text-faint">Service</span>
            <select
              className="select"
              value={serviceId}
              onChange={(e) => {
                const id = e.target.value
                setServiceId(id)
                const svc = catalog?.services.find((s) => s.id === id)
                if (svc?.signatures[0]) setSignatureId(svc.signatures[0])
              }}
            >
              {catalog?.services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {s.tier}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[11px] uppercase tracking-wider text-faint">Failure signature</span>
            <select className="select" value={signatureId} onChange={(e) => setSignatureId(e.target.value)}>
              {signatures.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} · {s.severity}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-[11px] uppercase tracking-wider text-faint">Version</span>
            <select className="select" value={version} onChange={(e) => setVersion(e.target.value)}>
              {(catalog?.versions ?? ['v1', 'v2', 'v3']).map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>

          <div className="flex items-end gap-2">
            <button type="button" className="btn btn-primary h-[38px]" onClick={() => fire(1)} disabled={busy}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />} Fire
            </button>
            <button type="button" className="btn h-[38px]" onClick={() => fire(3)} disabled={busy} title="Fire the same incident three times to watch it learn">
              <Send size={15} /> ×3
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-4">
          <Stepper stage={stage} busy={busy} />
          <span className="hidden items-center gap-1.5 text-[11.5px] text-faint sm:flex">
            <Sparkles size={12} /> Fire the same incident twice — the second time it answers from memory.
          </span>
        </div>

        {error && <p className="mt-3 text-[12.5px] text-[var(--bad)]">{error}</p>}
      </Panel>

      {/* Dual decision */}
      <div className="grid gap-5 lg:grid-cols-2">
        {showSkeleton ? (
          <>
            <SkeletonCard lines={6} />
            <SkeletonCard lines={6} />
          </>
        ) : (
          <>
            {off ? <DecisionCard result={off} mode="off" labelOf={labelOf} /> : <EmptyCard mode="off" />}
            {on ? <DecisionCard result={on} mode="on" labelOf={labelOf} /> : <EmptyCard mode="on" />}
          </>
        )}
      </div>

      {metrics && <MetricsBoard metrics={metrics} history={history} />}

      {history.length > 1 && (
        <Panel title="Recent incidents" subtitle="Click a row to re-open the full decision." icon={<Play size={15} />}>
          <div className="scroll-x">
            <table className="w-full min-w-[640px] border-collapse text-[12.5px]">
              <thead>
                <tr className="text-left text-[10.5px] uppercase tracking-wider text-faint">
                  <th className="py-2 pr-3 font-medium">#</th>
                  <th className="py-2 pr-3 font-medium">Service</th>
                  <th className="py-2 pr-3 font-medium">Signature</th>
                  <th className="py-2 pr-3 font-medium">Chosen</th>
                  <th className="py-2 pr-3 font-medium">Source</th>
                  <th className="py-2 pr-3 font-medium">Result</th>
                  <th className="py-2 pr-3 text-right font-medium">MTTR</th>
                </tr>
              </thead>
              <tbody>
                {[...history].reverse().slice(0, 40).map((r) => (
                  <tr
                    key={`${r.index}-${r.incident.serviceId}-${r.decision.action}`}
                    className="cursor-pointer border-t border-[var(--stroke)] transition-colors hover:bg-[var(--panel-2)]"
                    onClick={() => {
                      setOff(null)
                      setOn(r)
                    }}
                  >
                    <td className="num py-2 pr-3 text-dim">{r.index}</td>
                    <td className="py-2 pr-3 font-medium">{r.incident.serviceId}</td>
                    <td className="py-2 pr-3 text-muted">{r.incident.signatureId}</td>
                    <td className="py-2 pr-3">{labelOf(r.decision.action)}</td>
                    <td className="py-2 pr-3">
                      <Pill tone={r.decision.source === 'memory' ? 'ok' : r.decision.source === 'transfer' ? 'brand' : 'muted'}>
                        {r.decision.source}
                      </Pill>
                    </td>
                    <td className="py-2 pr-3">
                      <Pill tone={r.ok ? 'ok' : r.paged ? 'warn' : 'bad'}>{r.ok ? 'fixed' : r.paged ? 'paged' : 'wrong'}</Pill>
                    </td>
                    <td className="num py-2 pr-3 text-right">{mins(r.mttrMin)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  )
}

function EmptyCard({ mode }: { mode: 'off' | 'on' }) {
  return (
    <div className="glass grid min-h-[280px] place-items-center p-8 text-center">
      <div>
        <div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-full border border-dashed border-[var(--stroke-2)] text-[var(--fg-3)]">
          {mode === 'on' ? <Sparkles size={18} /> : <Zap size={18} />}
        </div>
        <p className="text-[13px] font-medium">{mode === 'on' ? 'Memory agent' : 'Stateless agent'}</p>
        <p className="mt-1 max-w-[28ch] text-[12px] text-dim">Fire an incident to see how this agent decides.</p>
      </div>
    </div>
  )
}

function Stepper({ stage, busy }: { stage: string; busy: boolean }) {
  const activeIdx = STAGES.findIndex((s) => s.key === stage)
  return (
    <div className="flex items-center gap-1.5">
      {STAGES.map((s, i) => {
        const done = stage === 'done' || (activeIdx > i && activeIdx !== -1 && activeIdx !== 0)
        const active = activeIdx === i && busy
        return (
          <div key={s.key} className="flex items-center gap-1.5">
            <span
              className={cn(
                'flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
                active
                  ? 'border-[color-mix(in_oklab,var(--brand-2)_50%,transparent)] bg-[var(--brand-bg)] text-[var(--brand-2)]'
                  : done
                    ? 'border-[color-mix(in_oklab,var(--ok)_40%,transparent)] bg-[var(--ok-bg)] text-[var(--ok)]'
                    : 'border-[var(--stroke)] text-faint',
              )}
            >
              {active && <Loader2 size={10} className="animate-spin" />}
              {s.label}
            </span>
            {i < STAGES.length - 1 && <span className="h-px w-3 bg-[var(--stroke-2)]" />}
          </div>
        )
      })}
    </div>
  )
}
