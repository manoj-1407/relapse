import { useState, type FormEvent } from 'react'
import { AlertTriangle, ArrowRight, BadgeCheck, Ban, Check, Clock, Play, RotateCcw, ShieldCheck, X } from 'lucide-react'
import { api } from '../../lib/api'
import { useApp } from '../../lib/app-context'
import { navigate } from '../../lib/hooks'
import type { BenchDomain, EvidenceClass, GuardEnv, GuardRequest, GuardResult, GuardVerdict } from '../../lib/types'
import { Panel, Pill, Segmented, type Tone } from '../ui/Primitives'
import { toast, type ToastTone } from '../ui/Toast'

/** Map a verdict tone onto a toast tone (brand/muted read as neutral info). */
const TOAST_TONE: Record<Tone, ToastTone> = { ok: 'ok', warn: 'warn', bad: 'bad', info: 'info', brand: 'info', muted: 'info' }

const VERDICT: Record<GuardVerdict, { label: string; tone: Tone; icon: typeof ShieldCheck; blurb: string }> = {
  allow: { label: 'ALLOW', tone: 'ok', icon: BadgeCheck, blurb: 'Nothing on record blocks it — safe to run.' },
  block: { label: 'BLOCK', tone: 'bad', icon: Ban, blurb: 'Verified to fail here. Do not run it.' },
  stale: { label: 'STALE', tone: 'warn', icon: Clock, blurb: 'Only worked on an older version. Unproven here.' },
  escalate: { label: 'ESCALATE', tone: 'brand', icon: AlertTriangle, blurb: 'Not cleared for autonomy — a human decides.' },
}

const CLASS: Record<EvidenceClass, { label: string; tone: Tone; blurb: string }> = {
  verified: { label: 'VERIFIED', tone: 'ok', blurb: 'Outcomes that actually ran. These decide the verdict, strongest first.' },
  observation: { label: 'OBSERVATION', tone: 'info', blurb: 'Patterns consolidated from repeated outcomes. They inform; they do not command.' },
  assertion: { label: 'ASSERTION', tone: 'muted', blurb: 'Human notes. Shown for context — never used as evidence.' },
}

const CLASS_ORDER: EvidenceClass[] = ['verified', 'observation', 'assertion']

/** One-click sample inputs. They prefill the form; they are not recorded results. */
const PRESETS: { label: string; req: GuardRequest }[] = [
  { label: 'SRE · fix in non-prod', req: { domain: 'sre', subject: 'checkout-api', context: { version: 'v9', signature: 'db-pool-exhaustion', env: 'nonprod' }, proposedAction: 'raise_pool_size' } },
  { label: 'SRE · same fix in prod', req: { domain: 'sre', subject: 'checkout-api', context: { version: 'v9', signature: 'db-pool-exhaustion', env: 'prod' }, proposedAction: 'raise_pool_size' } },
  { label: 'CI · flaky pipeline step', req: { domain: 'ci', subject: 'relapse/relapse', context: { version: 'main', signature: 'flaky-integration-test', env: 'nonprod' }, proposedAction: 'retry_job' } },
  { label: 'Coding · agent patch', req: { domain: 'coding', subject: 'acme/billing', context: { version: 'v3', signature: 'failing-unit-test', env: 'nonprod' }, proposedAction: 'rewrite_module' } },
]

export function GuardLab() {
  const { catalog } = useApp()
  const [domain, setDomain] = useState<BenchDomain>('sre')
  const [subject, setSubject] = useState('checkout-api')
  const [signature, setSignature] = useState('db-pool-exhaustion')
  const [version, setVersion] = useState('v9')
  const [env, setEnv] = useState<GuardEnv>('nonprod')
  const [action, setAction] = useState('raise_pool_size')
  const [result, setResult] = useState<GuardResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')

  const run = async (req: GuardRequest) => {
    setBusy(true)
    setErr('')
    setNote('')
    setDomain(req.domain)
    setSubject(req.subject)
    setSignature(req.context.signature)
    setVersion(req.context.version)
    setEnv(req.context.env ?? 'nonprod')
    setAction(req.proposedAction)
    const started = performance.now()
    try {
      const next = await api.guard(req)
      setResult(next)
      toast(`Recall complete · ${VERDICT[next.verdict].label}`, {
        tone: TOAST_TONE[VERDICT[next.verdict].tone],
        detail: `${next.evidence.length} evidence item${next.evidence.length === 1 ? '' : 's'} · ${Math.round(performance.now() - started)}ms`,
      })
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'The guard call failed')
    } finally {
      setBusy(false)
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run({ domain, subject: subject.trim(), context: { version: version.trim(), signature: signature.trim(), env }, proposedAction: action.trim() })
  }

  // The other half of the loop: record what really happened, then ask again so a
  // reviewer watches memory change the next verdict in the same screen.
  const record = async (outcome: 'worked' | 'failed') => {
    if (!result) return
    setBusy(true)
    setErr('')
    try {
      const started = performance.now()
      const { redacted } = await api.guardOutcome({ domain, subject: subject.trim(), context: { version: version.trim(), signature: signature.trim() }, action: result.action, outcome })
      const latency = Math.round(performance.now() - started)
      setResult(await api.guard({ domain, subject: subject.trim(), context: { version: version.trim(), signature: signature.trim(), env }, proposedAction: result.action }))
      setNote(`Recorded "${result.action}" as ${outcome}. Memory re-evaluated the action above.`)
      toast(`Retained "${result.action}" as ${outcome}`, {
        tone: outcome === 'worked' ? 'ok' : 'warn',
        detail: `Hindsight retain · ${latency}ms${redacted ? ` · ${redacted} redacted` : ''}`,
      })
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Recording the outcome failed')
    } finally {
      setBusy(false)
    }
  }

  const versions = catalog?.versions ?? []
  const actions = catalog?.actions?.map((a) => a.id) ?? []
  const services = catalog?.services?.map((s) => s.id) ?? []

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
      <Panel
        title="Compose a guard call"
        subtitle="Exactly the call any agent makes before it acts: memory in, a verdict out."
        icon={<ShieldCheck size={15} />}
      >
        <button
          type="button"
          onClick={() => void run(PRESETS[0]!.req)}
          className="mb-4 flex w-full items-center justify-between rounded-xl border border-[var(--stroke-2)] bg-[linear-gradient(115deg,color-mix(in_oklab,var(--brand-2)_14%,var(--panel)),var(--panel))] p-3 text-left transition-all hover:-translate-y-0.5"
        >
          <span>
            <b className="block text-xs">Start from a sample</b>
            <span className="text-[11px] text-muted">Load an SRE fix and ask the guard</span>
          </span>
          <Play size={15} className="text-[var(--brand-2)]" />
        </button>

        <form onSubmit={submit} className="space-y-4">
          <div>
            <span className="text-xs text-muted">Domain</span>
            <Segmented<BenchDomain>
              className="mt-2"
              value={domain}
              onChange={setDomain}
              options={[
                { value: 'sre', label: 'SRE' },
                { value: 'coding', label: 'Coding' },
                { value: 'ci', label: 'CI' },
              ]}
            />
          </div>

          <div>
            <label className="text-xs text-muted" htmlFor="guard-subject">Subject</label>
            <input id="guard-subject" className="input mt-2 h-10 w-full" list="guard-subject-options" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="checkout-api" />
            <datalist id="guard-subject-options">{services.map((s) => <option key={s} value={s} />)}</datalist>
          </div>

          <div>
            <label className="text-xs text-muted" htmlFor="guard-signature">Failure signature</label>
            <input id="guard-signature" className="input mt-2 h-10 w-full" value={signature} onChange={(e) => setSignature(e.target.value)} placeholder="db-pool-exhaustion" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-muted" htmlFor="guard-version">Version</label>
              <input id="guard-version" className="input mt-2 h-10 w-full" list="guard-version-options" value={version} onChange={(e) => setVersion(e.target.value)} placeholder="v9" />
              <datalist id="guard-version-options">{versions.map((v) => <option key={v} value={v} />)}</datalist>
            </div>
            <div>
              <span className="text-xs text-muted">Environment</span>
              <Segmented<GuardEnv>
                className="mt-2"
                size="sm"
                value={env}
                onChange={setEnv}
                options={[
                  { value: 'nonprod', label: 'non-prod' },
                  { value: 'prod', label: 'prod' },
                ]}
              />
            </div>
          </div>

          <div>
            <label className="text-xs text-muted" htmlFor="guard-action">Proposed action</label>
            <input id="guard-action" className="input mt-2 h-10 w-full" list="guard-action-options" value={action} onChange={(e) => setAction(e.target.value)} placeholder="raise_pool_size" />
            <datalist id="guard-action-options">{actions.map((a) => <option key={a} value={a} />)}</datalist>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <button disabled={busy} className="btn btn-primary h-10 px-4">{busy ? 'Asking…' : 'Ask Agent Guard'} <Play size={14} /></button>
            <button type="button" className="btn h-10 px-4" onClick={() => { setResult(null); setErr(''); setNote('') }}><RotateCcw size={14} /> Clear</button>
          </div>
        </form>

        <div className="mt-5 border-t border-[var(--stroke)] pt-4">
          <div className="text-[10px] font-bold tracking-[.18em] text-faint">SAMPLE INPUTS</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button key={p.label} type="button" disabled={busy} onClick={() => void run(p.req)} className="pill transition-colors hover:border-[var(--stroke-3)] hover:text-[var(--fg)]">
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </Panel>

      <div className="space-y-5">
        {err && (/(authenticat|not configured|401|503)/i.test(err) ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--stroke-2)] bg-[var(--panel-2)] px-4 py-3 text-xs">
            <Pill tone="warn">Operator session required</Pill>
            <span className="text-muted">This deployment runs the guard behind a login. Sign in to guard a live action.</span>
            <button className="btn btn-sm btn-primary" onClick={() => navigate('/login')}>Sign in</button>
          </div>
        ) : (
          <p role="alert" className="rounded-xl border border-[var(--bad)]/40 bg-[color-mix(in_oklab,var(--bad)_12%,transparent)] px-4 py-3 text-xs text-[var(--bad)]">{err}</p>
        ))}
        {!result && !err && (
          <Panel title="Waiting for a call" subtitle="Compose a request and the guard returns a verdict with the evidence behind it." icon={<ShieldCheck size={15} />}>
            <div className="grid gap-3 sm:grid-cols-2">
              {(Object.keys(VERDICT) as GuardVerdict[]).map((key) => {
                const v = VERDICT[key]
                const Icon = v.icon
                return (
                  <div key={key} className="rounded-xl border border-[var(--stroke)] bg-[var(--panel)] p-4">
                    <div className="flex items-center gap-2"><Icon size={15} className="text-[var(--brand-2)]" /><Pill tone={v.tone}>{v.label}</Pill></div>
                    <p className="mt-2 text-xs leading-6 text-muted">{v.blurb}</p>
                  </div>
                )
              })}
            </div>
          </Panel>
        )}

        {result && (
          <>
            <section className="relative overflow-hidden rounded-[22px] border border-[var(--stroke-2)] bg-[var(--panel-2)] p-5 sm:p-6">
              <div className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-[radial-gradient(circle,color-mix(in_oklab,var(--brand-2)_22%,transparent),transparent_70%)]" />
              <div className="relative flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  {(() => { const v = VERDICT[result.verdict]; const Icon = v.icon; return <span className="grid h-12 w-12 place-items-center rounded-2xl" style={{ background: `color-mix(in oklab, var(--${v.tone === 'brand' ? 'brand-2' : v.tone}) 16%, transparent)`, color: `var(--${v.tone === 'brand' ? 'brand-2' : v.tone})` }}><Icon size={24} /></span> })()}
                  <div>
                    <div className="flex items-center gap-2">
                      <Pill tone={VERDICT[result.verdict].tone}>{VERDICT[result.verdict].label}</Pill>
                      <span className="text-[11px] text-faint">{VERDICT[result.verdict].blurb}</span>
                    </div>
                    <p className="mt-2 max-w-2xl text-sm leading-7">{result.reason}</p>
                  </div>
                </div>
                <div className="grid gap-1 text-right text-[11px] text-faint">
                  <span className="mono">{result.subject} @ {result.version}</span>
                  <span className="mono">{result.action}</span>
                  <span>memory: {result.memoryMode === 'hindsight' ? 'Hindsight (live)' : 'offline mirror'}</span>
                  <span className="mono break-all">{result.requestId}</span>
                </div>
              </div>

              {result.policy && (
                <div className="relative mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--stroke)] bg-[var(--panel)] px-3 py-2 text-xs">
                  <Pill tone={result.policy.rule === 'memory' ? 'brand' : 'warn'}>policy: {result.policy.rule}</Pill>
                  <span className="text-muted">{result.policy.requiresApproval ? 'A human must approve this before it runs.' : 'Tightened by policy, not memory.'}</span>
                </div>
              )}
            </section>

            <Panel title="Evidence behind the verdict" subtitle="Grouped by trust class. Memory is not a prompt dump — it is a ranked stack you can audit." icon={<BadgeCheck size={15} />}>
              {/* Show the evidence summary prominently when no verified evidence exists */}
              {result.evidenceSummary && (
                <div className={`mb-3 rounded-xl border px-3 py-2.5 text-[12px] leading-6 ${result.evidence.some(e => e.class === 'verified') ? 'border-[var(--ok)]/30 bg-[var(--ok-bg)] text-[var(--ok)]' : 'border-[var(--info)]/30 bg-[var(--info-bg)] text-muted'}`}>
                  <span className="font-semibold">{result.evidence.some(e => e.class === 'verified') ? 'Evidence found: ' : 'No prior evidence: '}</span>
                  {result.evidenceSummary}
                </div>
              )}
              {CLASS_ORDER.map((key) => {
                const rows = result.evidence.filter((e) => e.class === key)
                const meta = CLASS[key]
                return (
                  <div key={key} className="border-b border-[var(--stroke)] py-3 last:border-0">
                    <div className="flex items-center gap-2">
                      <Pill tone={meta.tone}>{meta.label}</Pill>
                      <span className="text-[10px] text-faint">{rows.length} entr{rows.length === 1 ? 'y' : 'ies'}</span>
                    </div>
                    <p className="mt-1 text-[11px] leading-5 text-faint">{meta.blurb}</p>
                    {rows.length ? (
                      <ul className="mt-2 space-y-1.5">
                        {rows.map((e) => (
                          <li key={e.id} className="flex gap-2 text-xs leading-6">
                            <span className="mt-2 h-1.5 w-1.5 flex-none rounded-full bg-[var(--brand-2)]" />
                            <span className="text-muted">{e.text}{e.at && <span className="ml-1 text-faint">({new Date(e.at).toLocaleString()})</span>}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-xs text-faint">Nothing recorded in this class.</p>
                    )}
                  </div>
                )
              })}
            </Panel>

            <Panel title="Verified alternatives" subtitle="Actions memory has seen work on this exact version. Never the proposed action." icon={<ArrowRight size={15} />}>
              {result.alternatives.length ? (
                <div className="flex flex-wrap gap-2">
                  {result.alternatives.map((a) => (
                    <button key={a} type="button" onClick={() => void run({ domain, subject: subject.trim(), context: { version: version.trim(), signature: signature.trim(), env }, proposedAction: a })} className="pill pill-ok transition-transform hover:-translate-y-0.5">{a}</button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-faint">No verified alternative for this version yet. Record what happens next and the guard will know it.</p>
              )}
              <p className="mt-3 text-[10px] leading-5 text-faint">Click an alternative to guard it directly.</p>
            </Panel>

            <Panel title="Close the loop" subtitle="An agent reports what actually happened. This is the same verified-outcome tier the incident engine writes, so the next guard call can block or promote the action." icon={<Check size={15} />}>
              {note && <p role="status" className="mb-3 rounded-xl border border-[var(--stroke)] bg-[var(--panel)] px-3 py-2 text-xs text-muted">{note}</p>}
              <div className="flex flex-wrap gap-2">
                <button disabled={busy} onClick={() => void record('worked')} className="btn btn-sm btn-primary"><Check size={13} /> It worked</button>
                <button disabled={busy} onClick={() => void record('failed')} className="btn btn-sm"><X size={13} /> It failed</button>
              </div>
              <p className="mt-3 text-[10px] leading-5 text-faint">Recording a failure retires this action for {result.subject} {result.version}.</p>
            </Panel>
          </>
        )}
      </div>
    </div>
  )
}
