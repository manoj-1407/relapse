import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { BrainCircuit, BookOpen, ChevronDown, ChevronRight, ListChecks, Plus, RefreshCw, ScrollText, Search, Send, ShieldCheck, Sparkles } from 'lucide-react'
import { api } from '../../lib/api'
import { useApp } from '../../lib/app-context'
import type { Directive, Lessons, MentalModel, ProofReport, RecalledMemory, TrustReport } from '../../lib/types'
import { cn } from '../../lib/format'
import { Panel, Pill } from '../ui/Primitives'
import { SkeletonText } from '../ui/Skeleton'
import { toast } from '../ui/Toast'

type Status = 'idle' | 'busy' | 'ok' | 'error'
type Tab = 'surface' | 'knowledge'

const TABS: { id: Tab; label: string }[] = [
  { id: 'surface', label: 'Memory surface' },
  { id: 'knowledge', label: 'Knowledge base' },
]

export function HindsightView() {
  const { catalog } = useApp()
  const [trust, setTrust] = useState<TrustReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(true)
  const [tab, setTab] = useState<Tab>('surface')

  const load = useCallback(async () => {
    setBusy(true)
    try {
      setTrust(await api.trust())
      setError(null)
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Could not load the Hindsight report.')
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const observations = trust?.observations ?? []
  const directives = trust?.directives ?? []
  const mentalModels = trust?.mentalModels ?? []
  const online = trust?.mode === 'hindsight'

  return (
    <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-6 pb-8">
      {/* ── Hero ───────────────────────────────────────────────────────────── */}
      <section className="relative overflow-hidden rounded-[26px] border border-[var(--stroke-2)] bg-[var(--panel-2)] p-6 sm:p-8">
        <div
          className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full opacity-50 blur-3xl"
          style={{ background: 'radial-gradient(circle, color-mix(in oklab,var(--brand-2) 30%,transparent), transparent 68%)' }}
        />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-[720px]">
            <div className="flex items-center gap-2">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--brand-bg)] text-[var(--brand-2)]">
                <BrainCircuit size={18} />
              </span>
              <span className="eyebrow">HINDSIGHT / DEEP SURFACE</span>
            </div>
            <h1 className="mt-4 max-w-[22ch] text-[clamp(28px,4vw,42px)] font-semibold leading-[1.04] tracking-[-0.045em]">
              Relapse uses far more of Hindsight than retain and recall.
            </h1>
            <p className="mt-3 max-w-[68ch] text-[13.5px] leading-[1.85] text-muted sm:text-[14px]">
              Consolidated observations turn repeated outcomes into beliefs. Directives encode hard rules. Mental models are living
              runbooks that stay current as operational memory evolves.
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <Pill tone={online ? 'ok' : 'warn'} dot live>
              {online ? 'Hindsight connected' : 'Offline deterministic mirror'}
            </Pill>
            <span className="text-[11px] text-faint">
              {online
                ? 'Observations, directives and mental models are read from the live bank.'
                : 'A deterministic mirror is served while the live Hindsight bank is unavailable.'}
            </span>
          </div>
        </div>
        {error && (
          <div className="relative mt-4 flex items-center justify-between gap-3 rounded-xl border border-[var(--stroke-2)] bg-[var(--panel)] px-3 py-2 text-[12px] text-[var(--warn)]">
            <span>{error}</span>
            <button type="button" className="btn btn-sm" onClick={() => void load()}>
              Retry
            </button>
          </div>
        )}
      </section>

      {/* ── Tabs ───────────────────────────────────────────────────────────── */}
      <div role="tablist" aria-label="Hindsight sections" className="flex flex-wrap gap-2">
        {TABS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={tab === entry.id}
            onClick={() => setTab(entry.id)}
            className={cn(
              'rounded-xl border px-4 py-2 text-[12.5px] font-medium transition-colors',
              tab === entry.id
                ? 'border-[var(--brand-2)] bg-[var(--brand-bg)] text-[var(--brand-2)]'
                : 'border-[var(--stroke)] bg-[var(--panel)] text-muted hover:text-[var(--fg)]',
            )}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {tab === 'knowledge' ? (
        <KnowledgeTab services={catalog?.services ?? []} onSaved={() => void load()} />
      ) : (
        <>
      {/* ── Live proof ─────────────────────────────────────────────────────── */}
      <ProofPanel />

      {/* ── Consolidated observations ──────────────────────────────────────── */}
      <Panel
        title="Consolidated observations"
        subtitle="Beliefs learned across many outcomes — each backed by verified proof rather than a single note."
        icon={<Sparkles size={15} />}
        actions={
          <button type="button" aria-label="Refresh Hindsight report" className="btn btn-sm btn-ghost" onClick={() => void load()} disabled={busy}>
            <RefreshCw size={13} className={busy ? 'animate-spin' : ''} />
          </button>
        }
      >
        {!trust && busy ? (
          <SkeletonText lines={4} />
        ) : observations.length ? (
          <div className="grid gap-3 md:grid-cols-2">
            {observations.map((observation, index) => (
              <ObservationCard key={index} observation={observation} />
            ))}
          </div>
        ) : (
          <Empty
            title="No consolidated observations yet"
            body="Run incidents so Hindsight can consolidate repeated outcomes into a durable belief."
          />
        )}
      </Panel>

      {/* ── Directives ─────────────────────────────────────────────────────── */}
      <Panel
        title="Directives (hard rules)"
        subtitle="Operator-authored constraints applied to every decision, ranked by priority."
        icon={<ListChecks size={15} />}
      >
        <div className="grid gap-4 lg:grid-cols-[1fr_minmax(0,360px)]">
          <div className="flex flex-col gap-2">
            {directives.length ? (
              directives.map((directive) => <DirectiveRow key={directive.id} directive={directive} />)
            ) : (
              <Empty
                title="No directives defined"
                body="Add a hard rule to constrain how the agent behaves on future incidents."
              />
            )}
          </div>
          <DirectiveForm onCreated={load} />
        </div>
      </Panel>

      {/* ── Living runbooks ────────────────────────────────────────────────── */}
      <Panel
        title="Living runbooks (mental models)"
        subtitle="Hindsight mental models — playbooks synthesised from a query and refreshed as memory evolves."
        icon={<ScrollText size={15} />}
      >
        <div className="grid gap-4 lg:grid-cols-[1fr_minmax(0,360px)]">
          <div className="flex flex-col gap-3">
            {mentalModels.length ? (
              mentalModels.map((model) => <MentalModelCard key={model.id} model={model} />)
            ) : (
              <Empty
                title="No living runbooks yet"
                body="Publish a runbook for a service to synthesise a mental model from its accumulated memory."
              />
            )}
          </div>
          <RunbookPublisher onPublished={load} services={catalog?.services ?? []} />
        </div>
      </Panel>
        </>
      )}
    </div>
  )
}

/* ── Knowledge base tab ────────────────────────────────────────────────────── */
function KnowledgeTab({ services, onSaved }: { services: { id: string; name: string }[]; onSaved: () => void }) {
  const [lessons, setLessons] = useState<Lessons | null>(null)
  const [service, setService] = useState('')
  const [note, setNote] = useState('')
  const [status, setStatus] = useState('')
  const [reflecting, setReflecting] = useState(false)

  useEffect(() => {
    api.lessons().then(setLessons).catch((cause: unknown) => setStatus(cause instanceof Error ? cause.message : 'Could not load lessons.'))
  }, [])

  useEffect(() => {
    if (!service && services[0]) setService(services[0].id)
  }, [services, service])

  const save = async () => {
    setStatus('Saving…')
    const started = performance.now()
    try {
      const { redacted } = await api.postmortem({ serviceId: service, text: note.trim() })
      setNote('')
      setStatus('Retained in memory.')
      toast('Lesson retained in memory', {
        detail: `Hindsight retain · ${Math.round(performance.now() - started)}ms${redacted ? ` · ${redacted} redacted` : ''}`,
      })
      onSaved()
    } catch (cause: unknown) {
      setStatus(cause instanceof Error ? cause.message : 'Save failed')
    }
  }

  const reflect = async () => {
    setReflecting(true)
    try {
      setLessons(await api.lessons())
    } catch (cause: unknown) {
      setStatus(cause instanceof Error ? cause.message : 'Reflection failed')
    } finally {
      setReflecting(false)
    }
  }

  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Panel title="Teach a postmortem" subtitle="Store an operator-authored lesson for future recall." icon={<BookOpen size={15} />}>
        <label className="text-xs text-muted" htmlFor="knowledge-service">Service scope</label>
        <select id="knowledge-service" className="select mt-2 w-full" value={service} onChange={(event) => setService(event.target.value)}>
          {services.map((entry) => (
            <option key={entry.id} value={entry.id}>{entry.name}</option>
          ))}
        </select>
        <label className="mt-5 block text-xs text-muted" htmlFor="knowledge-note">Operational lesson</label>
        <textarea
          id="knowledge-note"
          className="input mt-2 min-h-40 w-full resize-y"
          maxLength={4000}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Record what happened, which action was tried, and the verified outcome. Do not include credentials or customer data."
        />
        <div className="mt-2 flex justify-between text-[10px] text-faint">
          <span>Use observed facts, not assumptions.</span>
          <span>{note.length}/4000</span>
        </div>
        <button disabled={note.trim().length < 8} onClick={() => void save()} className="btn btn-primary mt-4">
          <Plus size={14} /> Retain lesson
        </button>
        {status && <p role="status" className="mt-3 text-xs text-muted">{status}</p>}
      </Panel>
      <Panel
        title="Reflect across experience"
        subtitle="Generate a synthesis of retained incidents and operator notes."
        icon={<Sparkles size={15} />}
        actions={
          <button disabled={reflecting} onClick={() => void reflect()} className="btn btn-sm">
            <Sparkles size={13} />{reflecting ? 'Reflecting…' : 'Reflect now'}
          </button>
        }
      >
        {lessons?.text ? (
          <>
            <div className="rounded-xl border border-[var(--stroke)] bg-[var(--panel)] p-4 text-sm leading-7">{lessons.text}</div>
            <div className="mt-3 text-[10px] text-faint">Based on {lessons.basedOn.length} references</div>
            {lessons.basedOn.map((reference, index) => (
              <p key={index} className="mt-2 rounded-lg border border-[var(--stroke)] p-3 text-xs text-muted">{reference}</p>
            ))}
          </>
        ) : (
          <Empty title="No reflection available" body="Retain outcomes or lessons, then ask Hindsight to reflect." />
        )}
      </Panel>
    </div>
  )
}

/* ── Live proof ────────────────────────────────────────────────────────────── */
function ProofPanel() {
  const [proof, setProof] = useState<ProofReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(true)

  const load = useCallback(async () => {
    setBusy(true)
    try {
      setProof(await api.proof())
      setError(null)
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'Could not reach the proof endpoint.')
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const probe = proof?.probe ?? null
  const live = proof?.mode === 'hindsight' && Boolean(probe)

  return (
    <Panel
      title="Live proof"
      subtitle="Read straight from the connected backend: api version, feature flags and real bank counts."
      icon={<ShieldCheck size={15} />}
      actions={
        <button type="button" aria-label="Re-run the live proof" className="btn btn-sm btn-ghost" onClick={() => void load()} disabled={busy}>
          <RefreshCw size={13} className={busy ? 'animate-spin' : ''} />
        </button>
      }
    >
      {!proof && busy ? (
        <SkeletonText lines={3} />
      ) : (
        <div className="flex flex-col gap-4">
          <div
            className={cn(
              'flex flex-wrap items-center gap-3 rounded-xl border p-3 text-[12px]',
              live
                ? 'border-[var(--ok)]/40 bg-[color-mix(in_oklab,var(--ok)_10%,var(--panel))]'
                : 'border-[var(--warn)]/50 bg-[color-mix(in_oklab,var(--warn)_12%,var(--panel))]',
            )}
          >
            <Pill tone={live ? 'ok' : 'warn'} dot live>
              {live ? 'Hindsight (live)' : 'Offline mirror'}
            </Pill>
            <span className={live ? 'text-muted' : 'text-[var(--warn)]'}>
              {live
                ? `Bank ${proof?.bank} · api_version ${probe?.apiVersion} · checked ${proof ? new Date(proof.at).toLocaleTimeString() : ''}`
                : 'No live Hindsight is connected. These counts are the in-process deterministic mirror, not Hindsight.'}
            </span>
          </div>

          {error && <p role="alert" className="text-[12px] text-[var(--warn)]">{error}</p>}

          {probe && (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <ProofStat label="Retained units" value={probe.retained} detail="listMemories().total" />
                <ProofStat label="Observations" value={probe.observations} detail="consolidated beliefs" />
                <ProofStat label="Directives" value={probe.directives} detail="hard rules" />
                <ProofStat label="Mental models" value={probe.mentalModels} detail="living runbooks" />
              </div>
              <div className="rounded-xl border border-[var(--stroke)] bg-[var(--panel)] p-3">
                <div className="eyebrow">getVersion().features</div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {probe.features.length ? (
                    probe.features.map((feature) => <Chip key={feature}>{feature}</Chip>)
                  ) : (
                    <span className="text-[11px] text-faint">No feature flags reported by the deployment.</span>
                  )}
                </div>
              </div>
            </>
          )}

          <p className="text-[11px] leading-5 text-faint">
            For the full write-path proof — retain, recall, reflect, directives, mental models and consolidation with
            latency — run <span className="mono">npm run proof</span> against your live key.
          </p>
        </div>
      )}
    </Panel>
  )
}

function ProofStat({ label, value, detail }: { label: string; value: number; detail: string }) {
  return (
    <div className="rounded-xl border border-[var(--stroke)] bg-[var(--panel)] p-3">
      <div className="text-[11px] text-muted">{label}</div>
      <div className="mt-1 text-xl font-semibold">{value}</div>
      <div className="mt-0.5 text-[10px] text-faint">{detail}</div>
    </div>
  )
}

/* ── Observation card ──────────────────────────────────────────────────────── */
function ObservationCard({ observation }: { observation: RecalledMemory }) {
  const [open, setOpen] = useState(false)
  const evidence = observation.evidence ?? []
  return (
    <article className="flex flex-col gap-3 rounded-xl border border-[var(--stroke)] bg-[var(--panel)] p-4">
      <div className="flex flex-wrap items-center gap-2">
        {typeof observation.proofCount === 'number' && (
          <Pill tone="brand">{observation.proofCount} verified outcomes</Pill>
        )}
        {observation.outcome && <Pill tone={observation.outcome === 'worked' ? 'ok' : 'bad'}>{observation.outcome}</Pill>}
        <span className="eyebrow ml-auto">{observation.kind}</span>
      </div>
      <p className="text-[12.5px] leading-6 text-muted">{observation.text}</p>
      <div className="flex flex-wrap items-center gap-2">
        {observation.serviceId && <Chip>{observation.serviceId}</Chip>}
        {observation.signatureId && <Chip>{observation.signatureId}</Chip>}
        {observation.version && <Chip>{observation.version}</Chip>}
      </div>
      {evidence.length > 0 && (
        <div className="border-t border-[var(--stroke)] pt-2">
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setOpen((value) => !value)}>
            {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            {evidence.length} source fact{evidence.length === 1 ? '' : 's'}
          </button>
          {open && (
            <ul className="mt-2 flex flex-col gap-1.5">
              {evidence.map((fact, index) => (
                <li key={index} className="mono rounded-lg border border-[var(--stroke)] bg-[var(--panel-2)] px-3 py-1.5 text-[11.5px] text-dim">
                  {fact}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </article>
  )
}

/* ── Directive row + form ──────────────────────────────────────────────────── */
function DirectiveRow({ directive }: { directive: Directive }) {
  return (
    <article className="flex items-start gap-3 rounded-xl border border-[var(--stroke)] bg-[var(--panel)] p-3">
      <span className="mono grid h-8 w-8 flex-none place-items-center rounded-lg border border-[var(--stroke-2)] bg-[var(--panel-2)] text-[12px] font-semibold text-[var(--brand-2)]">
        {directive.priority}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <b className="text-[13px]">{directive.name}</b>
          <Pill tone={directive.active ? 'ok' : 'muted'}>{directive.active ? 'active' : 'inactive'}</Pill>
          {directive.tags.map((tag) => (
            <span key={tag} className="mono rounded-md border border-[var(--stroke)] px-1.5 py-0.5 text-[10px] text-faint">
              {tag}
            </span>
          ))}
        </div>
        <p className="mt-1 text-[12px] leading-6 text-muted">{directive.content}</p>
      </div>
    </article>
  )
}

function DirectiveForm({ onCreated }: { onCreated: () => void | Promise<void> }) {
  const [name, setName] = useState('')
  const [content, setContent] = useState('')
  const [priority, setPriority] = useState(50)
  const [status, setStatus] = useState<Status>('idle')
  const [error, setError] = useState<string | null>(null)

  const trimmedName = name.trim()
  const trimmedContent = content.trim()
  const nameOk = trimmedName.length >= 3 && trimmedName.length <= 120
  const contentOk = trimmedContent.length >= 8 && trimmedContent.length <= 1000
  const valid = nameOk && contentOk

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!valid) {
      setStatus('error')
      setError('Fix the highlighted fields before saving.')
      return
    }
    setStatus('busy')
    setError(null)
    try {
      await api.defineDirective({ name: trimmedName, content: trimmedContent, priority })
      setStatus('ok')
      setName('')
      setContent('')
      setPriority(50)
      await onCreated()
    } catch (cause: unknown) {
      setStatus('error')
      setError(cause instanceof Error ? cause.message : 'Could not save the directive.')
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-3 rounded-xl border border-[var(--stroke)] bg-[var(--panel)] p-4">
      <div className="eyebrow">NEW DIRECTIVE</div>
      <label className="flex flex-col gap-1.5">
        <span className="text-[11px] font-semibold text-muted">Name</span>
        <input
          className="input w-full"
          value={name}
          maxLength={140}
          placeholder="e.g. Never restart a primary database"
          onChange={(event) => setName(event.target.value)}
        />
        {name.length > 0 && !nameOk && <span className="text-[11px] text-[var(--bad)]">Name must be between 3 and 120 characters.</span>}
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-[11px] font-semibold text-muted">Content</span>
        <textarea
          className="input min-h-[92px] w-full resize-y"
          value={content}
          maxLength={1100}
          placeholder="Describe the rule in plain language. How the agent should behave when this rule applies."
          onChange={(event) => setContent(event.target.value)}
        />
        {content.length > 0 && !contentOk && (
          <span className="text-[11px] text-[var(--bad)]">Content must be between 8 and 1000 characters.</span>
        )}
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-[11px] font-semibold text-muted">Priority</span>
        <input
          type="number"
          className="input w-full"
          min={0}
          max={100}
          value={priority}
          onChange={(event) => {
            const next = Number(event.target.value)
            setPriority(Number.isFinite(next) ? next : 0)
          }}
        />
      </label>
      <div className="flex items-center justify-between gap-3">
        <span className="text-[11px] text-faint">
          {status === 'ok' ? 'Directive saved.' : status === 'error' && error ? error : `${trimmedContent.length}/1000`}
        </span>
        <button type="submit" className="btn btn-primary btn-sm" disabled={status === 'busy'}>
          {status === 'busy' ? <RefreshCw size={13} className="animate-spin" /> : <Plus size={13} />}
          {status === 'busy' ? 'Saving…' : 'Add directive'}
        </button>
      </div>
    </form>
  )
}

/* ── Mental model card + publisher ─────────────────────────────────────────── */
function MentalModelCard({ model }: { model: MentalModel }) {
  return (
    <article className="rounded-xl border border-[var(--stroke)] bg-[var(--panel)] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-[13px]">{model.name}</b>
        <Pill tone={model.stale ? 'warn' : 'ok'}>{model.stale ? 'stale' : 'fresh'}</Pill>
      </div>
      <div className="mt-1 flex items-center gap-2 text-[10.5px] text-faint">
        <Search size={12} />
        <span className="mono">{model.sourceQuery}</span>
      </div>
      <pre className="mono mt-3 max-h-[260px] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-[var(--stroke)] bg-[var(--panel-2)] p-3 text-[11.5px] leading-6 text-[var(--fg-2)]">
        {model.content}
      </pre>
    </article>
  )
}

function RunbookPublisher({
  onPublished,
  services,
}: {
  onPublished: () => void | Promise<void>
  services: { id: string; name: string; signatures: string[] }[]
}) {
  const [serviceId, setServiceId] = useState('')
  const [signatureId, setSignatureId] = useState('')
  const [status, setStatus] = useState<Status>('idle')

  useEffect(() => {
    if (!serviceId && services[0]) setServiceId(services[0].id)
  }, [services, serviceId])

  const signatures = services.find((service) => service.id === serviceId)?.signatures ?? []

  useEffect(() => {
    if (signatures.length && !signatures.includes(signatureId)) setSignatureId(signatures[0])
  }, [signatures, signatureId])

  const publish = async () => {
    if (!serviceId) return
    setStatus('busy')
    try {
      await api.publishRunbook({ serviceId, signatureId: signatureId || undefined })
      setStatus('ok')
      await onPublished()
    } catch {
      setStatus('error')
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-[var(--stroke)] bg-[var(--panel)] p-4">
      <div className="eyebrow">PUBLISH A RUNBOOK</div>
      <label className="flex flex-col gap-1.5">
        <span className="text-[11px] font-semibold text-muted">Service</span>
        <select className="select w-full" value={serviceId} onChange={(event) => setServiceId(event.target.value)}>
          <option value="">Select a service…</option>
          {services.map((service) => (
            <option key={service.id} value={service.id}>
              {service.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-[11px] font-semibold text-muted">Signature (optional)</span>
        <select className="select w-full" value={signatureId} onChange={(event) => setSignatureId(event.target.value)}>
          <option value="">All signatures</option>
          {signatures.map((signature) => (
            <option key={signature} value={signature}>
              {signature}
            </option>
          ))}
        </select>
      </label>
      <div className="flex items-center justify-between gap-3">
        <span className="text-[11px] text-faint">
          {status === 'ok' ? 'Runbook published.' : status === 'error' ? 'Could not publish.' : 'Synthesises a mental model.'}
        </span>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void publish()} disabled={status === 'busy' || !serviceId}>
          {status === 'busy' ? <RefreshCw size={13} className="animate-spin" /> : <Send size={13} />}
          {status === 'busy' ? 'Publishing…' : 'Publish runbook'}
        </button>
      </div>
    </div>
  )
}

/* ── Shared bits ───────────────────────────────────────────────────────────── */
function Chip({ children }: { children: string }) {
  return (
    <span className={cn('mono rounded-md border border-[var(--stroke)] px-2 py-0.5 text-[10.5px] text-faint')}>{children}</span>
  )
}

function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-xl border border-dashed border-[var(--stroke-2)] p-7 text-center">
      <div className="text-sm font-semibold">{title}</div>
      <p className="mx-auto mt-2 max-w-md text-xs leading-5 text-muted">{body}</p>
    </div>
  )
}
