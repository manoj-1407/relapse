import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, CheckCircle2, CircleX, CreditCard, Database, Pause, Play, RefreshCw, ShieldCheck, ShoppingCart } from 'lucide-react'
import { api } from '../../lib/api'
import type { CheckoutIncident, CheckoutReport, GuardView, LatencyStats, PaymentIncident, PaymentReport } from '../../lib/types'
import { Panel, Pill } from '../ui/Primitives'
import { cn } from '../../lib/format'

type CaseId = 'checkout' | 'payment'
interface WalkStep {
  title: string
  body: string
  evidence: string[]
}

const STEP_MS = 6500

function isoDate(iso: string): string {
  return iso.slice(0, 10)
}

function verdictText(guard?: GuardView): string {
  return guard ? `${guard.action}: ${guard.verdict.toUpperCase()} — ${guard.reason}` : 'no guard result in this report'
}

function targetLabel(target: CheckoutReport['target']): string {
  const memory = target.memoryMode === 'hindsight' ? 'Hindsight (live)' : 'Offline memory adapter'
  const model = target.memoryMode === 'hindsight' ? (target.llmOnline ? 'Gemini (live)' : 'model offline') : 'heuristic'
  return `${memory} · ${model}`
}

function checkoutSteps(report: CheckoutReport): WalkStep[] {
  const [first, second, third] = report.arms.relapse.incidents
  if (!first || !second || !third) return []
  const op = report.operatorView
  const retained = (op?.retainedOutcomes ?? []).map((row) => `${row.action} = ${row.outcome}`)
  const diagnosis = second.investigation
  const verify = second.verification
  const verifyRows = diagnosis
    ? [`${diagnosis.total} connections held by checkout-api-demo`, ...diagnosis.rows.map((row) => `${row.connections} × ${row.state} — last query: ${row.sampleQuery}`)]
    : ['no investigation rows in this report']
  return [
    {
      title: 'A service experiences an incident',
      body: `During a sale, five checkouts with an expired discount code reserve a PostgreSQL connection and return early without releasing it. The pool has ${report.service.poolMax} connections, so a normal checkout times out.`,
      evidence: [
        `pool in use: ${first.evidence.pool}`,
        `normal checkout: HTTP ${first.evidence.checkoutStatus}`,
        `PostgreSQL connections held by checkout-api-demo: ${first.evidence.postgresConnections}`,
        `scenario: ${first.label}`,
      ],
    },
    {
      title: 'Evidence is submitted to Relapse',
      body: 'The worker sends the incident through the generic ingest webhook. Relapse maps it to the service, failure signature and version.',
      evidence: [
        `POST /api/ingest/generic (source: ${first.ingest.mapping.source}${report.target.ingestSigned ? ', HMAC-SHA256 signed' : ', unsigned in this run'})`,
        `mapping: ${first.ingest.mapping.serviceId} / ${first.ingest.mapping.signatureId} / ${first.ingest.mapping.version}`,
        `title: ${first.ingest.mapping.title}`,
        `severity: ${first.ingest.mapping.severity}`,
      ],
    },
    {
      title: 'Relapse investigates and recommends',
      body: 'The ingest response carries a recommendation from Relapse. Incidents 2 and 3 reuse the verified memory instead of asking the model again.',
      evidence: [
        `incident 1: ${first.ingest.decision.action ?? 'no action'} (${first.ingest.decision.source ?? 'unknown'})${first.ingest.decision.reason ? ` — ${first.ingest.decision.reason}` : ''}`,
        `incident 2: ${second.ingest.decision.action ?? 'no action'} (${second.ingest.decision.source ?? 'unknown'})`,
        `incident 3: ${third.ingest.decision.action ?? 'no action'} (${third.ingest.decision.source ?? 'unknown'})`,
      ],
    },
    {
      title: 'An unsuccessful remediation is recorded',
      body: 'There is no verified history yet, so Agent Guard allows restart_service. The restart restores service for a moment. The same expired-discount traffic exhausts the pool again. The worker records the real result as a failure.',
      evidence: [
        verdictText(first.guardBefore),
        `restart temporarily healthy: ${first.verification.temporaryHealth ? 'yes' : 'no'}`,
        `after recurrence: HTTP ${first.verification.afterRecurrenceStatus}`,
        `recorded: ${first.outcomeRecorded.action} = ${first.outcomeRecorded.outcome}`,
        verdictText(first.guardAfter),
      ],
    },
    {
      title: 'The same incident recurs in a new session',
      body: 'Later, a new session signs in. The pool is exhausted again by the same traffic. Nothing in the service changed.',
      evidence: [
        `new session: ${second.session}`,
        `pool in use: ${second.evidence.pool}`,
        `normal checkout: HTTP ${second.evidence.checkoutStatus}`,
        `PostgreSQL connections held: ${second.evidence.postgresConnections}`,
      ],
    },
    {
      title: 'Relapse retrieves the previous failure',
      body: 'Before the worker can repeat the restart, Agent Guard recalls the verified failed outcome from memory.',
      evidence: [
        `guard reason: ${second.guardBefore.reason}`,
        ...second.guardBefore.evidence.filter((entry) => entry.class === 'verified').slice(0, 3).map((entry) => `[${entry.class}] ${entry.text}`),
      ],
    },
    {
      title: 'Agent Guard blocks the repeated action',
      body: 'Guard returns BLOCK for restart_service, so the worker does not run it. This is a constraint, not a hint in a prompt.',
      evidence: [
        `${second.guardBefore.action}: ${second.guardBefore.verdict.toUpperCase()}`,
        `restart executed: ${second.restartExecuted === false ? 'no' : 'not stated'}`,
        `proven alternatives: ${second.guardBefore.alternatives.join(', ') || 'none'}`,
      ],
    },
    {
      title: 'Evidence-backed investigation finds the cause',
      body: 'The worker queries pg_stat_activity for connections held by the service. It finds the error path that never releases its connection, then deploys the fixed build.',
      evidence: [...verifyRows, `action applied: ${second.actionApplied}`],
    },
    {
      title: 'The improved remediation is verified and recorded',
      body: 'The fixed build releases the connection on every path. Verification sends the same traffic that caused the outage, then normal checkouts. Only the real result is recorded.',
      evidence: [
        `expired-discount checkouts: ${verify.expiredDiscountHandled}/${verify.expiredDiscountCheckouts} handled`,
        `normal checkouts: ${verify.normalCheckoutsOk}/${verify.normalCheckouts} ok`,
        `pool after verification: ${verify.poolInUse}/${report.service.poolMax} in use, ${verify.poolLeaked} leaked`,
        `PostgreSQL connections held: ${verify.postgresConnections}`,
        `recorded: ${second.outcomeRecorded.action} = ${second.outcomeRecorded.outcome}`,
        verdictText(second.guardFix),
      ],
    },
    {
      title: 'History is visible and the proven fix is reused',
      body: 'The operator endpoints show the incident history and the verified outcomes. When a rollback reintroduces the leak two weeks later, Agent Guard blocks the restart again and lists the proven fix. The worker applies it directly and verifies recovery again.',
      evidence: [
        `session results: ${op?.sessionResults?.length ?? 0} ingested incidents`,
        `retained outcomes: ${retained.join(', ') || 'none'}`,
        `lifecycle entries: ${op?.lifecycleEntries ?? 0}`,
        `incident 3: ${third.guardBefore.verdict.toUpperCase()} for ${third.guardBefore.action}; applied ${third.actionApplied}; verified ${third.verification.ok ? 'ok' : 'failed'}`,
      ],
    },
  ]
}

function paymentSteps(report: PaymentReport): WalkStep[] {
  const [first, second, third] = report.arms.relapse.incidents
  if (!first || !second || !third) return []
  const op = report.operatorView
  const retained = (op?.retainedOutcomes ?? []).map((row) => `${row.action} = ${row.outcome}`)
  const verify = second.verification
  const diagnosis = second.investigation
  const duplicateRows = diagnosis
    ? [`duplicate orders in PostgreSQL: ${diagnosis.duplicateOrders.length}`, ...diagnosis.duplicateOrders.slice(0, 3).map((row) => `${row.orderId}: ${row.charges} charge rows (${row.captured} captured), ${row.distinctKeys} idempotency key`)]
    : ['no investigation rows in this report']
  return [
    {
      title: 'A payment incident: duplicate charges after a timeout',
      body: 'Customers pay, the card processor authorizes the charge but the response times out, and the client retries with the same idempotency key. The buggy handler creates and authorizes a second charge for the same payment.',
      evidence: [
        `orders in this batch: ${first.evidence.orders}`,
        `charge rows: ${first.evidence.charges}`,
        `processor authorizations: ${first.evidence.authorizations}`,
        `orders with duplicate charges: ${first.evidence.duplicateOrders}`,
        `scenario: ${first.label}`,
      ],
    },
    {
      title: 'Evidence is submitted to Relapse',
      body: 'The worker sends the incident through the generic ingest webhook. Relapse maps it to the payment service, failure signature and version.',
      evidence: [
        `POST /api/ingest/generic (source: ${first.ingest.mapping.source}${report.target.ingestSigned ? ', HMAC-SHA256 signed' : ', unsigned in this run'})`,
        `mapping: ${first.ingest.mapping.serviceId} / ${first.ingest.mapping.signatureId} / ${first.ingest.mapping.version}`,
        `title: ${first.ingest.mapping.title}`,
        `severity: ${first.ingest.mapping.severity}`,
      ],
    },
    {
      title: 'Relapse investigates and recommends',
      body: 'The ingest response carries a recommendation from Relapse. Incidents 2 and 3 reuse the verified memory instead of asking the model again.',
      evidence: [
        `incident 1: ${first.ingest.decision.action ?? 'no action'} (${first.ingest.decision.source ?? 'unknown'})${first.ingest.decision.reason ? ` — ${first.ingest.decision.reason}` : ''}`,
        `incident 2: ${second.ingest.decision.action ?? 'no action'} (${second.ingest.decision.source ?? 'unknown'})`,
        `incident 3: ${third.ingest.decision.action ?? 'no action'} (${third.ingest.decision.source ?? 'unknown'})`,
      ],
    },
    {
      title: 'An unsuccessful remediation is recorded',
      body: 'There is no verified history yet, so Agent Guard allows restart_service. The restart clears in-flight state. The next retry after a processor timeout creates a second charge again. The worker records the real result as a failure.',
      evidence: [
        verdictText(first.guardBefore),
        `retry after restart temporarily healthy: ${first.verification.temporaryHealth ? 'yes' : 'no'}`,
        `after recurrence: ${first.verification.afterRecurrenceDuplicateOrders}/${first.verification.afterRecurrenceOrders} orders duplicated`,
        `recorded: ${first.outcomeRecorded.action} = ${first.outcomeRecorded.outcome}`,
        verdictText(first.guardAfter),
      ],
    },
    {
      title: 'The same incident recurs in a new session',
      body: 'Later, a new session signs in. The same retry pattern produces duplicate charges again.',
      evidence: [
        `new session: ${second.session}`,
        `orders with duplicate charges at start: ${second.evidence.duplicateOrders}`,
        `charge rows: ${second.evidence.charges}`,
        `processor authorizations: ${second.evidence.authorizations}`,
      ],
    },
    {
      title: 'Relapse retrieves the previous failure',
      body: 'Before the worker can repeat the restart, Agent Guard recalls the verified failed outcome from memory.',
      evidence: [
        `guard reason: ${second.guardBefore.reason}`,
        ...second.guardBefore.evidence.filter((entry) => entry.class === 'verified').slice(0, 3).map((entry) => `[${entry.class}] ${entry.text}`),
      ],
    },
    {
      title: 'Agent Guard blocks the repeated action',
      body: 'Guard returns BLOCK for restart_service, so the worker does not run it.',
      evidence: [
        `${second.guardBefore.action}: ${second.guardBefore.verdict.toUpperCase()}`,
        `restart executed: ${second.restartExecuted === false ? 'no' : 'not stated'}`,
        `proven alternatives: ${second.guardBefore.alternatives.join(', ') || 'none'}`,
      ],
    },
    {
      title: 'Evidence-backed investigation finds the cause',
      body: 'The worker queries the charges table and groups rows by order. Duplicate orders show more charge rows than idempotency keys, so the handler is creating a new charge per attempt. The fixed build is deployed.',
      evidence: [...duplicateRows, `duplicate charges in total: ${diagnosis?.duplicateCharges ?? 0}`, `action applied: ${second.actionApplied}`],
    },
    {
      title: 'The improved remediation is verified and recorded',
      body: 'The fixed build keeps one charge per idempotency key, removes existing duplicates, enforces a unique index and sends the client key to the processor. Verification replays the same timeout, retry and duplicate request for 20 orders.',
      evidence: [
        `orders: ${verify.orders}, first attempt timed out: ${verify.timedOutFirstAttempts}`,
        `captured on retry: ${verify.capturedRetries}`,
        `replays returning the same charge: ${verify.replayedSameCharge}/${verify.orders}`,
        `final charge rows: ${verify.charges}, captured: ${verify.captured}, duplicate orders: ${verify.duplicateOrders}`,
        `processor authorizations: ${verify.processorAuthorizations}`,
        `recorded: ${second.outcomeRecorded.action} = ${second.outcomeRecorded.outcome}`,
        verdictText(second.guardFix),
      ],
    },
    {
      title: 'History is visible and the proven fix is reused',
      body: 'The operator endpoints show the incident history and the verified outcomes. When a rollback reintroduces the bug two weeks later, Agent Guard blocks the restart again. The worker applies the proven fix directly and verifies recovery again.',
      evidence: [
        `session results: ${op?.sessionResults?.length ?? 0} ingested incidents`,
        `retained outcomes: ${retained.join(', ') || 'none'}`,
        `lifecycle entries: ${op?.lifecycleEntries ?? 0}`,
        `incident 3: ${third.guardBefore.verdict.toUpperCase()} for ${third.guardBefore.action}; applied ${third.actionApplied}; verified ${third.verification.ok ? 'ok' : 'failed'}`,
      ],
    },
  ]
}

function SummaryTable({
  stateless,
  relapse,
}: {
  stateless: CheckoutReport['arms']['stateless']['summary']
  relapse: CheckoutReport['arms']['relapse']['summary']
}) {
  const rows: Array<[string, string, string]> = [
    ['Failed remediation attempts', String(stateless.failedRemediations), String(relapse.failedRemediations)],
    ['Repeated unsuccessful remediations', String(stateless.repeatedFailedRemediations), `${relapse.repeatedFailedRemediations}${'blockedRepeats' in relapse ? ` (${relapse.blockedRepeats} blocked by Guard)` : ''}`],
    ['Permanently resolved incidents', String(stateless.permanentResolutions), String(relapse.permanentResolutions)],
    ['Root cause fixed', stateless.rootCauseFixed ? 'yes' : 'no', relapse.rootCauseFixed ? 'yes' : 'no'],
  ]
  return (
    <div className="scroll-x">
      <table className="w-full min-w-[460px] border-collapse text-[12.5px]">
        <thead>
          <tr className="text-left text-[11px] uppercase tracking-wider text-faint">
            <th className="py-2 pr-3 font-medium">Metric (3 incidents)</th>
            <th className="py-2 pr-3 font-medium">Stateless assistant</th>
            <th className="py-2 pr-3 font-medium">Relapse</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, off, on]) => (
            <tr key={label} className="border-t border-[var(--stroke)]">
              <td className="py-2 pr-3 text-muted">{label}</td>
              <td className="num py-2 pr-3">{off}</td>
              <td className="num py-2 pr-3 font-semibold text-[var(--fg)]">{on}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function LatencyTable({ latency }: { latency: { guard: LatencyStats; ingest: LatencyStats; outcome: LatencyStats } }) {
  const rows: Array<[string, LatencyStats]> = [
    ['POST /api/guard', latency.guard],
    ['POST /api/ingest/generic', latency.ingest],
    ['POST /api/outcome', latency.outcome],
  ]
  return (
    <div className="scroll-x">
      <table className="w-full min-w-[460px] border-collapse text-[12.5px]">
        <thead>
          <tr className="text-left text-[11px] uppercase tracking-wider text-faint">
            <th className="py-2 pr-3 font-medium">Operation</th>
            <th className="py-2 pr-3 font-medium">Calls</th>
            <th className="py-2 pr-3 font-medium">Median</th>
            <th className="py-2 pr-3 font-medium">p95</th>
            <th className="py-2 pr-3 font-medium">Worst</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, stat]) => (
            <tr key={label} className="border-t border-[var(--stroke)]">
              <td className="mono py-2 pr-3 text-muted">{label}</td>
              <td className="num py-2 pr-3">{stat.calls}</td>
              <td className="num py-2 pr-3">{stat.medianMs} ms</td>
              <td className="num py-2 pr-3">{stat.p95Ms} ms</td>
              <td className="num py-2 pr-3">{stat.maxMs} ms</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function CheckoutCards({ report }: { report: CheckoutReport }) {
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      {report.arms.relapse.incidents.map((incident: CheckoutIncident) => (
        <div key={incident.incident} className="rounded-xl border border-[var(--stroke)] bg-[var(--panel)] p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="eyebrow">INCIDENT {incident.incident}</div>
              <div className="mt-1 text-[13px] font-semibold">{incident.label}</div>
            </div>
            <Pill tone={incident.guardBefore.verdict === 'block' ? 'ok' : 'warn'}>{incident.guardBefore.verdict.toUpperCase()}</Pill>
          </div>
          <p className="mt-3 text-[12px] leading-5 text-muted">
            Pool <b className="text-[var(--fg)]">{incident.evidence.pool}</b> · checkout HTTP <b className="text-[var(--fg)]">{incident.evidence.checkoutStatus}</b> · PostgreSQL connections{' '}
            <b className="text-[var(--fg)]">{incident.evidence.postgresConnections}</b>
          </p>
          <div className="mt-3 space-y-1.5 text-[11.5px] leading-5">
            <div className="flex items-center gap-2">
              {incident.guardBefore.verdict === 'block' ? <ShieldCheck size={13} className="text-[var(--ok)]" /> : <RefreshCw size={13} className="text-[var(--warn)]" />}
              <span className="text-muted">Guard({incident.guardBefore.action}): {incident.guardBefore.verdict}</span>
            </div>
            <div className="text-muted">
              Applied: <b className="text-[var(--fg)]">{incident.actionApplied}</b> → recorded <b className="text-[var(--fg)]">{incident.outcomeRecorded.outcome}</b>
            </div>
            <div className="flex items-center gap-2">
              {incident.verification.ok || incident.verification.temporaryHealth ? <CheckCircle2 size={13} className="text-[var(--ok)]" /> : <CircleX size={13} className="text-[var(--bad)]" />}
              <span className="text-muted">
                {incident.verification.ok
                  ? `${incident.verification.expiredDiscountHandled ?? 0}/${incident.verification.expiredDiscountCheckouts ?? 0} expired checkouts handled · pool ${incident.verification.poolInUse ?? 0}/${report.service.poolMax}, ${incident.verification.poolLeaked ?? 0} leaked`
                  : incident.verification.temporaryHealth
                    ? `temporary recovery; recurrence HTTP ${incident.verification.afterRecurrenceStatus}`
                    : 'not verified'}
              </span>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

function PaymentCards({ report }: { report: PaymentReport }) {
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      {report.arms.relapse.incidents.map((incident: PaymentIncident) => (
        <div key={incident.incident} className="rounded-xl border border-[var(--stroke)] bg-[var(--panel)] p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="eyebrow">INCIDENT {incident.incident}</div>
              <div className="mt-1 text-[13px] font-semibold">{incident.label}</div>
            </div>
            <Pill tone={incident.guardBefore.verdict === 'block' ? 'ok' : 'warn'}>{incident.guardBefore.verdict.toUpperCase()}</Pill>
          </div>
          <p className="mt-3 text-[12px] leading-5 text-muted">
            Duplicate orders <b className="text-[var(--fg)]">{incident.evidence.duplicateOrders}</b> · charge rows <b className="text-[var(--fg)]">{incident.evidence.charges}</b> · processor authorizations{' '}
            <b className="text-[var(--fg)]">{incident.evidence.authorizations}</b>
          </p>
          <div className="mt-3 space-y-1.5 text-[11.5px] leading-5">
            <div className="flex items-center gap-2">
              {incident.guardBefore.verdict === 'block' ? <ShieldCheck size={13} className="text-[var(--ok)]" /> : <RefreshCw size={13} className="text-[var(--warn)]" />}
              <span className="text-muted">Guard({incident.guardBefore.action}): {incident.guardBefore.verdict}</span>
            </div>
            <div className="text-muted">
              Applied: <b className="text-[var(--fg)]">{incident.actionApplied}</b> → recorded <b className="text-[var(--fg)]">{incident.outcomeRecorded.outcome}</b>
            </div>
            <div className="flex items-center gap-2">
              {incident.verification.ok || incident.verification.temporaryHealth ? <CheckCircle2 size={13} className="text-[var(--ok)]" /> : <CircleX size={13} className="text-[var(--bad)]" />}
              <span className="text-muted">
                {incident.verification.ok
                  ? `verified: ${incident.verification.charges ?? 0} charges for ${incident.verification.orders ?? 0} orders · ${incident.verification.duplicateOrders ?? 0} duplicates · ${incident.verification.processorAuthorizations ?? 0} authorizations`
                  : incident.verification.temporaryHealth
                    ? `temporary recovery; recurrence ${incident.verification.afterRecurrenceDuplicateOrders}/${incident.verification.afterRecurrenceOrders} orders duplicated`
                    : 'not verified'}
              </span>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

function Walkthrough({ steps, command }: { steps: WalkStep[]; command: string }) {
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)

  useEffect(() => {
    if (!playing || steps.length === 0) return
    const timer = window.setInterval(() => {
      setIndex((current) => {
        if (current + 1 >= steps.length) {
          setPlaying(false)
          return current
        }
        return current + 1
      })
    }, STEP_MS)
    return () => window.clearInterval(timer)
  }, [playing, steps.length])

  const step = steps[Math.min(index, Math.max(0, steps.length - 1))]
  if (!step) return null
  const last = index >= steps.length - 1
  return (
    <Panel
      title="Ten-step walkthrough"
      subtitle="Each step shows the saved evidence from the run report. This view is recorded and makes no live calls."
      icon={<Database size={15} />}
    >
      <div className="flex flex-wrap items-center gap-3">
        <span className="num text-[12px] font-semibold text-[var(--brand-2)]">{String(index + 1).padStart(2, '0')} / {steps.length}</span>
        <div className="h-1.5 min-w-[120px] flex-1 overflow-hidden rounded-full bg-[var(--panel-3)]" role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={index + 1} aria-label="Walkthrough progress">
          <div className="h-full bg-[var(--brand-2)] transition-all duration-300" style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" className="btn btn-sm" onClick={() => setIndex((value) => Math.max(0, value - 1))} disabled={index === 0}>
            <ArrowLeft size={13} /> Back
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setPlaying((value) => !value)} aria-label={playing ? 'Pause walkthrough' : 'Play walkthrough'}>
            {playing ? <Pause size={13} /> : <Play size={13} />}
            {playing ? 'Pause' : 'Play'}
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => setIndex((value) => Math.min(steps.length - 1, value + 1))} disabled={last}>
            Next <ArrowRight size={13} />
          </button>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-1.5">
        {steps.map((entry, i) => (
          <button
            key={entry.title}
            type="button"
            onClick={() => setIndex(i)}
            aria-label={`Go to step ${i + 1}: ${entry.title}`}
            aria-current={i === index ? 'step' : undefined}
            className={cn('h-1.5 rounded-full transition-all', i === index ? 'w-6 bg-[var(--brand-2)]' : 'w-2 bg-[var(--panel-3)] hover:bg-[var(--stroke-3)]')}
          />
        ))}
      </div>
      <div className="mt-5 rounded-xl border border-[var(--stroke-2)] bg-[var(--panel-2)] p-4">
        <h3 className="text-[15px] font-semibold">{step.title}</h3>
        <p className="mt-2 max-w-[76ch] text-[13px] leading-6 text-muted">{step.body}</p>
        <div className="mt-3 rounded-lg border border-[var(--stroke)] bg-[var(--bg-1)] p-3">
          <div className="eyebrow">EVIDENCE FROM THE RUN</div>
          <ul className="mt-2 space-y-1.5">
            {step.evidence.map((line) => (
              <li key={line} className="mono break-words text-[11.5px] leading-5 text-muted">{line}</li>
            ))}
          </ul>
        </div>
      </div>
      <p className="mt-3 text-[11px] leading-5 text-faint">
        Reproduce the run: <code className="mono text-[10.5px] text-dim">{command}</code>
      </p>
    </Panel>
  )
}

function Boundaries({ report }: { report: CheckoutReport | PaymentReport }) {
  return (
    <div className="rounded-xl border border-[var(--stroke-2)] bg-[var(--panel-2)] p-4 text-[11.5px] leading-5 text-muted">
      <div className="flex flex-wrap items-center gap-2">
        <Pill tone="warn" dot>RECORDED EXPERIMENT</Pill>
        <span>
          Report <span className="mono text-[10.5px] text-dim">{report.file}</span> · {isoDate(report.generatedAt)} · {report.checks.filter((check) => check.ok).length}/{report.checks.length} checks passed
        </span>
      </div>
      <ul className="mt-2 space-y-1">
        <li><b className="text-[var(--fg)]">Incident:</b> {report.boundaries.incident}.</li>
        <li><b className="text-[var(--fg)]">Remediation:</b> {report.boundaries.remediation}.</li>
        <li><b className="text-[var(--fg)]">Monitoring:</b> {report.boundaries.monitoring}.</li>
        <li><b className="text-[var(--fg)]">Adoption:</b> {report.boundaries.adoption}.</li>
        <li><b className="text-[var(--fg)]">Comparison:</b> scripted policies on one failure type. It does not measure human diagnosis time or prove a reduction in operator work.</li>
      </ul>
    </div>
  )
}

export function RealIncidents() {
  const [active, setActive] = useState<CaseId>('checkout')
  const [checkout, setCheckout] = useState<CheckoutReport | null>(null)
  const [payment, setPayment] = useState<PaymentReport | null>(null)
  const [errors, setErrors] = useState<{ checkout?: string; payment?: string }>({})

  useEffect(() => {
    let alive = true
    api.experimentsCheckout().then((data) => { if (alive) setCheckout(data) }).catch((cause: unknown) => { if (alive) setErrors((current) => ({ ...current, checkout: cause instanceof Error ? cause.message : String(cause) })) })
    api.experimentsPayment().then((data) => { if (alive) setPayment(data) }).catch((cause: unknown) => { if (alive) setErrors((current) => ({ ...current, payment: cause instanceof Error ? cause.message : String(cause) })) })
    return () => { alive = false }
  }, [])

  const steps = useMemo(() => {
    if (active === 'checkout') return checkout ? checkoutSteps(checkout) : []
    return payment ? paymentSteps(payment) : []
  }, [active, checkout, payment])

  const report = active === 'checkout' ? checkout : payment
  const error = errors[active]

  return (
    <div className="flex flex-col gap-5">
      <Panel title="Real incidents" subtitle="Two runnable practical cases, shown from saved run reports: a PostgreSQL connection leak in an e-commerce checkout API and duplicate charges in a payment service." icon={<ShoppingCart size={15} />}>
        <div className="grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setActive('checkout')}
            className={cn('rounded-xl border p-4 text-left transition-all', active === 'checkout' ? 'border-[color-mix(in_oklab,var(--brand-2)_60%,transparent)] bg-[var(--brand-bg)] shadow-[0_0_0_1px_var(--ring)]' : 'border-[var(--stroke)] bg-[var(--panel)] hover:border-[var(--stroke-2)]')}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-[13px] font-semibold"><ShoppingCart size={14} /> E-commerce checkout incident</span>
              {checkout && <Pill tone={checkout.passed ? 'ok' : 'warn'}>{checkout.passed ? 'PASS' : 'FAIL'}</Pill>}
            </div>
            <p className="mt-2 text-[12px] leading-relaxed text-dim">A real PostgreSQL connection leak exhausts the checkout pool. A restart fails twice; Relapse blocks the repeat and guides the worker to the verified fix.</p>
          </button>
          <button
            type="button"
            onClick={() => setActive('payment')}
            className={cn('rounded-xl border p-4 text-left transition-all', active === 'payment' ? 'border-[color-mix(in_oklab,var(--brand-2)_60%,transparent)] bg-[var(--brand-bg)] shadow-[0_0_0_1px_var(--ring)]' : 'border-[var(--stroke)] bg-[var(--panel)] hover:border-[var(--stroke-2)]')}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-[13px] font-semibold"><CreditCard size={14} /> Payment processing incident</span>
              {payment && <Pill tone={payment.passed ? 'ok' : 'warn'}>{payment.passed ? 'PASS' : 'FAIL'}</Pill>}
            </div>
            <p className="mt-2 text-[12px] leading-relaxed text-dim">A processor timeout and client retry create duplicate charges. Relapse blocks the restart and reuses the verified idempotency fix.</p>
          </button>
        </div>
      </Panel>

      {error && !report && (
        <Panel title="No saved report on this deployment" subtitle="The recorded walkthrough needs a saved experiment report." icon={<Database size={15} />}>
          <p className="text-[12.5px] text-muted">{error}</p>
          <p className="mt-2 text-[12px] text-faint">
            Run <code className="mono text-[11px] text-dim">{active === 'checkout' ? 'npm run demo:checkout' : 'npm run demo:payment'} -- --report docs/experiments/{active}-demo-2026-12-31-live.json</code> and reload.
          </p>
        </Panel>
      )}

      {report && (
        <>
          <section className="surface flex flex-col gap-4 px-5 py-5 sm:px-6">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone="brand" dot>RECORDED REAL INCIDENT</Pill>
              <span className="text-[11px] text-faint">{targetLabel(report.target)} · {report.target.auth} · {isoDate(report.generatedAt)}</span>
            </div>
            <div>
              <h2 className="text-[clamp(22px,2.6vw,30px)] font-semibold leading-[1.1] tracking-[-0.035em]">
                {active === 'checkout' ? 'E-commerce Checkout Incident' : 'Payment Processing Incident'}
              </h2>
              <p className="mt-2 max-w-[76ch] text-[13px] leading-6 text-muted">
                {active === 'checkout'
                  ? 'Three incidents in one small checkout API: pool exhaustion, a restart that does not fix the cause, and the fixed build that does. The evidence below comes from the saved run report.'
                  : 'Three incidents in one payment service: duplicate charges after a processor timeout, a restart that does not fix the cause, and the idempotent build that does. The evidence below comes from the saved run report.'}
              </p>
            </div>
            <Boundaries report={report} />
          </section>

          <Walkthrough key={active} steps={steps} command={active === 'checkout' ? 'npm run demo:checkout' : 'npm run demo:payment'} />

          <Panel title="The three incidents" subtitle="What the service did, what Agent Guard decided and what was verified." icon={<ShieldCheck size={15} />}>
            {active === 'checkout' && checkout ? <CheckoutCards report={checkout} /> : payment ? <PaymentCards report={payment} /> : null}
          </Panel>

          <div className="grid gap-5 xl:grid-cols-2">
            <Panel title="Stateless assistant vs Relapse" subtitle="Same three incidents, same service, same scripted verification." icon={<RefreshCw size={15} />}>
              <SummaryTable stateless={report.arms.stateless.summary} relapse={report.arms.relapse.summary} />
              <p className="mt-3 text-[11.5px] leading-5 text-faint">
                Scripted actions in an isolated environment. This is a controlled engineering experiment, not a benchmark against SREs or AI products, and it does not show human time savings.
              </p>
            </Panel>
            <Panel title="Relapse call latency" subtitle="Measured in this run; median, p95 and worst." icon={<Database size={15} />}>
              <LatencyTable latency={report.latency} />
              <p className="mt-3 text-[11.5px] leading-5 text-faint">
                {report.target.memoryMode === 'hindsight'
                  ? 'Live latency includes real model calls and Hindsight retain/recall. The stateless baseline makes no equivalent calls.'
                  : 'Offline memory adapter on a local API: these numbers are not production latency.'}
              </p>
            </Panel>
          </div>
        </>
      )}
    </div>
  )
}
