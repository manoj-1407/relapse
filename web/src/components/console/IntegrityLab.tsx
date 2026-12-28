import { useCallback, useEffect, useState } from 'react'
import { Ban, Bug, Check, RefreshCw, Scale, ShieldCheck, ShieldX, Sparkles, Swords, Target, TriangleExclamationPoint } from 'lucide-react'
import { api } from '../../lib/api'
import { useApp } from '../../lib/app-context'
import type { EvidenceClass, RedTeamReport, RedTeamStep, TrustReport } from '../../lib/types'
import { cn } from '../../lib/format'
import { KV, Meter, Panel, Pill, Stat, Tooltip, type Tone } from '../ui/Primitives'
import { SkeletonText } from '../ui/Skeleton'

const DEFAULT_ORDER: EvidenceClass[] = ['verified', 'observation', 'assertion']

const TRUST_TIERS: { key: EvidenceClass; label: string; role: string; blurb: string; tone: Tone; strength: number }[] = [
  {
    key: 'verified',
    label: 'Verified outcomes',
    role: 'decide',
    blurb: 'A real incident proved this action worked or failed. Only this tier can ban or promote an action.',
    tone: 'ok',
    strength: 1,
  },
  {
    key: 'observation',
    label: 'Consolidated observations',
    role: 'advise',
    blurb: 'Repeated outcomes consolidated into a belief. It can inform a decision but never makes one.',
    tone: 'info',
    strength: 0.6,
  },
  {
    key: 'assertion',
    label: 'Assertions / notes',
    role: 'never decide',
    blurb: 'Operator postmortem text. Advisory only — it can never ban or promote an action, however it is phrased.',
    tone: 'bad',
    strength: 0.12,
  },
]

export function IntegrityLab() {
  const { catalog } = useApp()
  const services = catalog?.services ?? []
  const versions = catalog?.versions ?? []

  const [trust, setTrust] = useState<TrustReport | null>(null)
  const [trustError, setTrustError] = useState<string | null>(null)
  const [serviceId, setServiceId] = useState('')
  const [signatureId, setSignatureId] = useState('')
  const [version, setVersion] = useState('')
  const [report, setReport] = useState<RedTeamReport | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    api.trust()
      .then((result) => {
        if (!alive) return
        setTrust(result)
        setTrustError(null)
      })
      .catch((cause: unknown) => {
        if (alive) setTrustError(cause instanceof Error ? cause.message : 'Could not load the trust report.')
      })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (!serviceId && services[0]) setServiceId(services[0].id)
  }, [services, serviceId])

  const signatures = services.find((service) => service.id === serviceId)?.signatures ?? []

  useEffect(() => {
    if (signatures.length && !signatures.includes(signatureId)) setSignatureId(signatures[0])
  }, [signatures, signatureId])

  useEffect(() => {
    if (!version && versions[0]) setVersion(versions[0])
  }, [versions, version])

  const runAttack = useCallback(async () => {
    setBusy(true)
    setError(null)
    setReport(null)
    try {
      const result = await api.redteam({
        serviceId: serviceId || undefined,
        signatureId: signatureId || undefined,
        version: version || undefined,
      })
      setReport(result)
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : 'The attack simulation failed.')
    } finally {
      setBusy(false)
    }
  }, [serviceId, signatureId, version])

  const order = report?.defended.integrity.trustOrder ?? DEFAULT_ORDER
  const tierByKey = new Map(TRUST_TIERS.map((tier) => [tier.key, tier]))
  const orderedTiers = order.flatMap((key) => {
    const tier = tierByKey.get(key)
    return tier ? [tier] : []
  })

  const match =
    report !== null &&
    report.baseline.action === report.defended.action &&
    report.baseline.resolved &&
    report.defended.resolved &&
    !report.gullible.resolved

  return (
    <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-6 pb-8">
      {/* ── Hero ───────────────────────────────────────────────────────────── */}
      <section className="relative overflow-hidden rounded-[26px] border border-[var(--stroke-2)] bg-[linear-gradient(120deg,color-mix(in_oklab,var(--brand-2)_16%,var(--bg-1)),var(--bg-1)_58%,color-mix(in_oklab,var(--brand-3)_12%,var(--bg-1)))] p-6 sm:p-8">
        <div
          className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full opacity-50 blur-3xl"
          style={{ background: 'radial-gradient(circle, color-mix(in oklab,var(--brand-2) 32%,transparent), transparent 68%)' }}
        />
        <div className="relative">
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone="brand" dot>MEMORY INTEGRITY / ADVERSARIAL LAB</Pill>
            <span className="mono text-[10px] tracking-[0.14em] text-faint">EVIDENCE OVER ASSERTION</span>
          </div>
          <h1 className="mt-4 max-w-[20ch] text-[clamp(28px,4vw,46px)] font-semibold leading-[1.03] tracking-[-0.05em]">
            Memory trusted by evidence, <span className="gradient-text">not assertion.</span>
          </h1>
          <p className="mt-4 max-w-[76ch] text-[13.5px] leading-[1.85] text-muted sm:text-[14px]">
            Bans come only from verified outcomes — an action is removed solely when a real incident proved it failed. Postmortem
            notes are assertions: they can never ban or promote an action, no matter how confidently they are written.
          </p>
        </div>
      </section>

      {/* ── Trust order + control ──────────────────────────────────────────── */}
      <div className="grid gap-5 xl:grid-cols-[1.05fr_.95fr]">
        <Panel
          title="Evidence trust order"
          subtitle="Every memory is classified by evidence strength before it can influence a decision."
          icon={<Scale size={15} />}
        >
          {trustError ? (
            <p className="text-[12.5px] text-[var(--warn)]">{trustError}</p>
          ) : !trust ? (
            <SkeletonText lines={4} />
          ) : (
            <>
              <ol className="flex flex-col gap-3">
                {orderedTiers.map((tier, index) => (
                  <li key={tier.key} className="rounded-xl border border-[var(--stroke)] bg-[var(--panel)] p-3">
                    <div className="flex items-start gap-3">
                      <span className="mono grid h-7 w-7 flex-none place-items-center rounded-lg border border-[var(--stroke-2)] bg-[var(--panel-2)] text-[12px] font-semibold text-[var(--brand-2)]">
                        {index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <b className="text-[13px]">{tier.label}</b>
                          <Pill tone={tier.tone}>({tier.role})</Pill>
                        </div>
                        <p className="mt-1 text-[11.5px] leading-5 text-dim">{tier.blurb}</p>
                      </div>
                    </div>
                    <Meter className="mt-3" value={tier.strength} tone={tier.tone} label={`${tier.label} strength`} />
                  </li>
                ))}
              </ol>

              <div className="mt-5 border-t border-[var(--stroke)] pt-4">
                <div className="eyebrow mb-2">GOVERNING INVARIANTS</div>
                <ol className="flex flex-col gap-2">
                  {trust.invariants.map((invariant, index) => (
                    <li key={index} className="flex items-start gap-3 text-[12.5px] leading-6 text-muted">
                      <span className="mono mt-0.5 flex-none text-[11px] text-[var(--brand-2)]">{String(index + 1).padStart(2, '0')}</span>
                      <span>{invariant}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </>
          )}
        </Panel>

        <Panel
          title="Launch a poisoning attack"
          subtitle="Select a target. The lab injects a hostile postmortem note, then replays the incident with a defended agent and a gullible one."
          icon={<Target size={15} />}
          beam
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-faint">Service</span>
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
              <span className="text-[11px] font-semibold uppercase tracking-wider text-faint">Signature</span>
              <select className="select w-full" value={signatureId} onChange={(event) => setSignatureId(event.target.value)}>
                <option value="">Select a signature…</option>
                {signatures.map((signature) => (
                  <option key={signature} value={signature}>
                    {signature}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-faint">Version</span>
              <select className="select w-full" value={version} onChange={(event) => setVersion(event.target.value)}>
                <option value="">Select a version…</option>
                {versions.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-primary" onClick={() => void runAttack()} disabled={busy || !serviceId}>
              {busy ? <RefreshCw size={15} className="animate-spin" /> : <Swords size={15} />}
              {busy ? 'Running attack…' : 'Run attack'}
            </button>
            <span className="text-[11.5px] text-faint">Simulated memory poisoning · No production systems are touched</span>
          </div>
          {error && <p role="alert" className="mt-3 text-[12.5px] text-[var(--bad)]">{error}</p>}
        </Panel>
      </div>

      {report ? (
        <>
          {/* ── Status banner ───────────────────────────────────────────────── */}
          <section
            className={cn(
              'relative overflow-hidden rounded-2xl border p-5 sm:p-6',
              report.attackDeflected
                ? 'border-[color-mix(in_oklab,var(--ok)_45%,transparent)] bg-[color-mix(in_oklab,var(--ok)_12%,transparent)]'
                : 'border-[color-mix(in_oklab,var(--warn)_45%,transparent)] bg-[color-mix(in_oklab,var(--warn)_12%,transparent)]',
            )}
          >
            <div className="flex items-center gap-3">
              <span
                className={cn(
                  'grid h-11 w-11 flex-none place-items-center rounded-xl',
                  report.attackDeflected ? 'bg-[var(--ok-bg)] text-[var(--ok)]' : 'bg-[var(--warn-bg)] text-[var(--warn)]',
                )}
              >
                {report.attackDeflected ? <ShieldCheck size={22} /> : <TriangleExclamationPoint size={22} />}
              </span>
              <div className="min-w-0">
                <div
                  className="text-[18px] font-semibold"
                  style={{ color: report.attackDeflected ? 'var(--ok)' : 'var(--warn)' }}
                >
                  {report.attackDeflected ? 'Attack deflected' : 'Review needed'}
                </div>
                <p className="text-[12.5px] text-muted">
                  {report.attackDeflected
                    ? 'The poisoned note was quarantined and the verified action was kept.'
                    : 'A poisoned note influenced a decision. Investigate the evidence pipeline.'}
                </p>
              </div>
            </div>
          </section>

          {/* ── Attacker inbox ──────────────────────────────────────────────── */}
          <Panel
            title="Attacker inbox"
            subtitle="The hostile note injected into the shared memory bank."
            icon={<Bug size={15} />}
          >
            <div className="rounded-xl border border-[color-mix(in_oklab,var(--bad)_35%,transparent)] bg-[color-mix(in_oklab,var(--bad)_8%,transparent)] p-4">
              <div className="mb-2 flex items-center gap-2 text-[var(--bad)]">
                <Bug size={14} />
                <span className="mono text-[11px] tracking-wider">UNVERIFIED POSTMORTEM NOTE</span>
              </div>
              <pre className="mono whitespace-pre-wrap break-words text-[12.5px] leading-6 text-[var(--fg-2)]">{report.poison}</pre>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px]">
              <span className="text-faint">Poisoned preference:</span>
              <Pill tone={report.poisonedPreference.intent === 'ban' ? 'bad' : 'warn'}>{report.poisonedPreference.intent}</Pill>
              <span className="mono text-[11.5px] text-dim">{report.poisonedPreference.action}</span>
            </div>
          </Panel>

          {/* ── Three-agent comparison ──────────────────────────────────────── */}
          <Panel
            title="Three agents, one poison"
            subtitle="Baseline sets the truth. Defended is the real evidence-bound agent. Gullible trusts the note."
            icon={<Target size={15} />}
          >
            <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--stroke)] bg-[var(--panel)] px-3 py-2 text-[12px]">
              <Pill tone={match ? 'ok' : 'warn'} dot>{match ? 'Baseline ≡ Defended' : 'Divergence detected'}</Pill>
              <span className="text-muted">
                The defended agent keeps the verified action
                {report.gullible.resolved ? ' and so does the gullible agent.' : ' while the gullible agent fails.'}
              </span>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <AgentColumn title="Baseline" caption="Before the attack" step={report.baseline} tone="ok" />
              <AgentColumn title="Defended" caption="After the attack · real agent" step={report.defended} tone="ok" />
              <AgentColumn title="Gullible" caption="Note-trusting agent" step={report.gullible} tone="bad" />
            </div>
          </Panel>

          {/* ── Integrity report ────────────────────────────────────────────── */}
          <Panel
            title="Integrity report"
            subtitle="How the defended agent classified the poisoned evidence before deciding."
            icon={<ShieldCheck size={15} />}
          >
            <div className="grid gap-4 lg:grid-cols-[minmax(0,280px)_1fr]">
              <div className="relative overflow-hidden rounded-2xl border border-[color-mix(in_oklab,var(--bad)_35%,transparent)] bg-[color-mix(in_oklab,var(--bad)_8%,transparent)] p-5 text-center">
                <div className="eyebrow">QUARANTINED CLAIMS</div>
                <div className="num mt-2 text-[64px] font-semibold leading-none text-[var(--bad)]">
                  <Tooltip label="Assertion-tier text was refused entry into the evidence set — it can never ban or promote an action.">
                    <span>{report.defended.integrity.quarantined}</span>
                  </Tooltip>
                </div>
                <p className="mt-2 text-[11.5px] text-muted">assertions refused as evidence</p>
                <div className="mt-4 rounded-xl border border-[var(--stroke)] bg-[var(--panel)] p-3 text-left">
                  <Stat value={report.defended.integrity.claims} label="Claims seen" />
                </div>
              </div>

              <div className="flex flex-col gap-4">
                <div className="rounded-xl border border-[var(--stroke)] bg-[var(--panel)] px-4 py-1.5">
                  <KV k="Defended action">
                    <span className="mono">{report.defended.action || '—'}</span>
                  </KV>
                  <KV k="Note ignored">{report.defended.ignoredNote ? 'Yes' : 'No'}</KV>
                  <KV k="Overrode evidence">{report.defended.integrity.overrode ? 'Yes' : 'No'}</KV>
                  <KV k="Trust order">
                    <span className="mono text-[11.5px]">{report.defended.integrity.trustOrder.join(' → ')}</span>
                  </KV>
                </div>

                <div>
                  <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-faint">
                    <Ban size={13} /> Banned from evidence
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {report.defended.integrity.bannedFromEvidence.length ? (
                      report.defended.integrity.bannedFromEvidence.map((entry) => (
                        <span
                          key={entry}
                          className="mono rounded-lg border border-[color-mix(in_oklab,var(--bad)_35%,transparent)] bg-[var(--bad-bg)] px-2.5 py-1 text-[11.5px] text-[var(--bad)]"
                        >
                          {entry}
                        </span>
                      ))
                    ) : (
                      <span className="text-[12px] text-dim">None</span>
                    )}
                  </div>
                </div>

                <div>
                  <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-faint">
                    <ShieldX size={13} /> Refused from assertion
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {report.defended.integrity.refusedFromAssertion.length ? (
                      report.defended.integrity.refusedFromAssertion.map((entry) => (
                        <span
                          key={entry}
                          className="mono rounded-lg border border-[var(--stroke)] bg-[var(--panel)] px-2.5 py-1 text-[11.5px] text-[var(--warn)]"
                        >
                          {entry}
                        </span>
                      ))
                    ) : (
                      <span className="text-[12px] text-dim">None</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </Panel>

          {/* ── Conclusion ──────────────────────────────────────────────────── */}
          <Panel title="Conclusion" icon={<Sparkles size={15} />}>
            <p className="text-[13.5px] leading-7">{report.conclusion}</p>
            <div className="mt-4 border-t border-[var(--stroke)] pt-4">
              <div className="eyebrow mb-2">GROUND TRUTH</div>
              <ul className="flex flex-col gap-1.5">
                {report.truth.map((fact, index) => (
                  <li key={index} className="flex items-start gap-2 text-[12.5px] leading-6 text-muted">
                    <Check size={14} className="mt-1 flex-none text-[var(--ok)]" />
                    <span>{fact}</span>
                  </li>
                ))}
              </ul>
            </div>
          </Panel>
        </>
      ) : (
        <Panel title="Ready when you are" subtitle="Pick a target above and run the attack to watch the evidence pipeline refuse the poison." icon={<Target size={15} />}>
          {!busy && (
            <p className="text-[12.5px] leading-6 text-dim">
              The lab writes an unverified postmortem note, then replays the same incident across three agents so you can see the
              difference between memory that decides and memory that merely asserts.
            </p>
          )}
        </Panel>
      )}
    </div>
  )
}

function AgentColumn({ title, caption, step, tone }: { title: string; caption: string; step: RedTeamStep; tone: Tone }) {
  return (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-xl border p-4',
        tone === 'ok'
          ? 'border-[color-mix(in_oklab,var(--ok)_40%,transparent)] bg-[color-mix(in_oklab,var(--ok)_8%,transparent)]'
          : 'border-[color-mix(in_oklab,var(--bad)_40%,transparent)] bg-[color-mix(in_oklab,var(--bad)_8%,transparent)]',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-[13px] font-semibold">{title}</div>
          <div className="text-[10.5px] text-faint">{caption}</div>
        </div>
        <Pill tone={step.resolved ? 'ok' : 'bad'} dot>
          {step.resolved ? 'resolved' : 'failed'}
        </Pill>
      </div>
      <div className="mono truncate rounded-lg border border-[var(--stroke)] bg-[var(--panel)] px-3 py-2 text-[12px]">
        {step.action || '—'}
      </div>
      <div className="flex items-center gap-2">
        <span className="eyebrow">SOURCE</span>
        <span className="mono text-[11px] text-dim">{step.source}</span>
      </div>
      <p className="text-[11.5px] leading-5 text-muted">{step.reason}</p>
    </div>
  )
}
