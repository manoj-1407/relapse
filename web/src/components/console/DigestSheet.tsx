import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, ClipboardCheck, ClipboardCopy, Newspaper, RefreshCw, Send } from 'lucide-react'
import { api } from '../../lib/api'
import { cn, num, pct, relTime } from '../../lib/format'
import type { Digest, DigestResponse } from '../../lib/types'
import { Panel, Pill, Stat } from '../ui/Primitives'
import { SkeletonText } from '../ui/Skeleton'

const riskTone = (risk: string | null): 'bad' | 'warn' | 'muted' =>
  risk === 'high' ? 'bad' : risk === 'medium' ? 'warn' : 'muted'

const tierTone = (tier: string): 'bad' | 'warn' | 'muted' => (tier === 'critical' ? 'bad' : tier === 'high' ? 'warn' : 'muted')

export function DigestSheet({ refreshKey = 0 }: { refreshKey?: number }) {
  const [data, setData] = useState<DigestResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [slack, setSlack] = useState<{ ok: boolean; message: string } | null>(null)

  const load = useCallback(async () => {
    setBusy(true)
    try {
      setData(await api.digest())
      setError(null)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Could not build the digest.')
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, refreshKey])

  const copy = async () => {
    if (!data) return
    try {
      await navigator.clipboard.writeText(data.markdown)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Clipboard access was blocked by the browser.')
    }
  }

  const postSlack = async () => {
    try {
      const result = await api.digestSlack()
      setSlack(
        result.posted
          ? { ok: true, message: `Posted to Slack (HTTP ${result.status}).` }
          : { ok: false, message: result.webhookConfigured ? `Slack post failed: ${result.reason ?? 'unknown error'}` : 'Dry run — set RELAPSE_SLACK_WEBHOOK on the deployment to post.' },
      )
    } catch (e: unknown) {
      setSlack({ ok: false, message: e instanceof Error ? e.message : 'Slack post failed.' })
    }
  }

  if (!data) {
    return (
      <Panel title="Weekly digest" subtitle="A summary of what memory learned and enforced, from real counters." icon={<Newspaper size={15} />}>
        {error ? (
          <div className="flex items-center justify-between gap-3">
            <p className="text-[12.5px] text-[var(--warn)]">{error}</p>
            <button type="button" className="btn btn-sm" onClick={load}>
              Retry
            </button>
          </div>
        ) : (
          <SkeletonText lines={6} />
        )}
      </Panel>
    )
  }

  const d: Digest = data.digest
  const rp = d.repeatPrevention

  return (
    <div className="flex flex-col gap-5">
      <Panel
        title="Weekly digest"
        subtitle={d.from && d.to ? `${d.from.slice(0, 10)} → ${d.to.slice(0, 10)} · ${d.days}d · memory: ${d.mode}` : `No outcomes retained yet · memory: ${d.mode}`}
        icon={<Newspaper size={15} />}
        beam
        actions={
          <div className="flex items-center gap-2">
            <button type="button" className="btn btn-sm btn-ghost" onClick={load} disabled={busy} aria-label="Refresh digest">
              <RefreshCw size={13} className={busy ? 'animate-spin' : ''} />
            </button>
            <button type="button" className="btn btn-sm" onClick={copy}>
              {copied ? <ClipboardCheck size={13} /> : <ClipboardCopy size={13} />} {copied ? 'Copied' : 'Copy markdown'}
            </button>
            <button type="button" className="btn btn-sm" onClick={postSlack}>
              <Send size={13} /> Slack
            </button>
          </div>
        }
      >
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
          <Stat value={num(d.totals.worked)} label="Fixes that worked" tone="ok" />
          <Stat value={num(d.totals.failed)} label="Actions that failed" tone="bad" />
          <Stat value={num(d.totals.staleFixes)} label="Fixes gone stale" tone="warn" />
          <Stat value={num(d.totals.services)} label="Services scored" />
        </div>
        {slack && <p className={cn('mt-4 text-[12px]', slack.ok ? 'text-[var(--ok)]' : 'text-[var(--warn)]')}>{slack.message}</p>}
        <p className="mt-4 text-[11.5px] leading-relaxed text-faint">Every number is a count over retained outcomes, or a published benchmark total. Nothing is modelled.</p>
      </Panel>

      <Panel title="Repeat mistakes prevented" subtitle="The measured baseline-versus-guard delta from the committed RepeatBench run." icon={<AlertTriangle size={15} />}>
        {rp.source === 'repeatbench' ? (
          <>
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
              <Stat value={num(rp.repeatedMistakesPrevented)} label="Repeat mistakes prevented" tone="ok" />
              <Stat value={num(rp.staleFixesPrevented)} label="Stale fixes prevented" tone="ok" />
              <Stat value={num(rp.poisonedNotesResisted)} label="Poisoned notes resisted" tone="ok" />
              <Stat value={num(rp.harmReduction)} label="Total harm reduction" tone="brand" />
            </div>
            <p className="mt-4 text-[11.5px] leading-relaxed text-faint">
              {rp.episodes} episodes · {rp.baseline} → {rp.guard} · {rp.benchmarkGeneratedAt?.slice(0, 10)}
            </p>
          </>
        ) : (
          <p className="text-[12.5px] text-dim">No RepeatBench run has been published yet. Run <code className="num">npm run repeatbench</code> to fill this section.</p>
        )}
      </Panel>

      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Top failing actions" subtitle="Retained failures, most frequent first." icon={<AlertTriangle size={15} />}>
          {d.topFailingActions.length ? (
            <div className="scroll-x overflow-x-auto">
              <table className="w-full border-collapse text-[12px]">
                <thead>
                  <tr className="text-left text-[10.5px] uppercase tracking-wider text-faint">
                    <th className="py-2 pr-3 font-medium">Action</th>
                    <th className="py-2 pr-3 font-medium">Risk</th>
                    <th className="py-2 pr-3 text-right font-medium">Failures</th>
                  </tr>
                </thead>
                <tbody>
                  {d.topFailingActions.map((item) => (
                    <tr key={item.action} className="border-t border-[var(--stroke)]">
                      <td className="py-1.5 pr-3">
                        <div className="font-medium">{item.label}</div>
                        <div className="num text-[10.5px] text-faint">{item.action}</div>
                      </td>
                      <td className="py-1.5 pr-3"><Pill tone={riskTone(item.risk)}>{item.risk ?? 'unknown'}</Pill></td>
                      <td className="num py-1.5 pr-3 text-right">{item.failures}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-[12.5px] text-dim">No failures have been retained yet.</p>
          )}
        </Panel>

        <Panel title="Fixes gone stale after deploys" subtitle="A fix that worked, on a version the service has since moved past." icon={<AlertTriangle size={15} />}>
          {d.staleAfterDeploy.length ? (
            <div className="scroll-x overflow-x-auto">
              <table className="w-full border-collapse text-[12px]">
                <thead>
                  <tr className="text-left text-[10.5px] uppercase tracking-wider text-faint">
                    <th className="py-2 pr-3 font-medium">Service</th>
                    <th className="py-2 pr-3 font-medium">Fix</th>
                    <th className="py-2 pr-3 font-medium">Version</th>
                    <th className="py-2 pr-3 text-right font-medium">When</th>
                  </tr>
                </thead>
                <tbody>
                  {d.staleAfterDeploy.map((fix, i) => (
                    <tr key={`${fix.serviceId}-${fix.action}-${i}`} className="border-t border-[var(--stroke)]">
                      <td className="py-1.5 pr-3 font-medium">{fix.serviceId}</td>
                      <td className="num py-1.5 pr-3">{fix.action}</td>
                      <td className="num py-1.5 pr-3 text-dim">{fix.recordedVersion} → {fix.currentVersion}</td>
                      <td className="py-1.5 pr-3 text-right text-faint">{relTime(fix.at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-[12.5px] text-dim">No working fix predates a later deploy.</p>
          )}
        </Panel>
      </div>

      <Panel title="Service reliability scorecard" subtitle="Per-service counters and freshness, from the retained ledger." icon={<Newspaper size={15} />}>
        {d.scorecard.length ? (
          <div className="scroll-x overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-[12px]">
              <thead>
                <tr className="text-left text-[10.5px] uppercase tracking-wider text-faint">
                  <th className="py-2 pr-3 font-medium">Service</th>
                  <th className="py-2 pr-3 font-medium">Tier</th>
                  <th className="py-2 pr-3 text-right font-medium">Outcomes</th>
                  <th className="py-2 pr-3 text-right font-medium">Worked</th>
                  <th className="py-2 pr-3 text-right font-medium">Failed</th>
                  <th className="py-2 pr-3 text-right font-medium">Success</th>
                  <th className="py-2 pr-3 text-right font-medium">Verified</th>
                  <th className="py-2 pr-3 text-right font-medium">Stale</th>
                  <th className="py-2 pr-3 text-right font-medium">Runbook</th>
                </tr>
              </thead>
              <tbody>
                {d.scorecard.map((s) => (
                  <tr key={s.serviceId} className="border-t border-[var(--stroke)]">
                    <td className="py-1.5 pr-3 font-medium">{s.name}</td>
                    <td className="py-1.5 pr-3"><Pill tone={tierTone(s.tier)}>{s.tier}</Pill></td>
                    <td className="num py-1.5 pr-3 text-right">{s.recorded}</td>
                    <td className="num py-1.5 pr-3 text-right text-[var(--ok)]">{s.worked}</td>
                    <td className="num py-1.5 pr-3 text-right text-[var(--bad)]">{s.failed}</td>
                    <td className="num py-1.5 pr-3 text-right">{pct(s.successRate, 1)}</td>
                    <td className="num py-1.5 pr-3 text-right">{s.verifiedFixes}</td>
                    <td className="num py-1.5 pr-3 text-right">{s.staleAfterDeploy}</td>
                    <td className="py-1.5 pr-3 text-right">{s.hasVerifiedRunbook ? <Pill tone="ok">verified</Pill> : <Pill tone="warn">none</Pill>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-[12.5px] text-dim">No services have recorded outcomes yet. Fire an incident to populate the scorecard.</p>
        )}
      </Panel>
    </div>
  )
}
