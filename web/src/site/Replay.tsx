import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, FileUp, Play, RefreshCw } from 'lucide-react'
import { api } from '../lib/api'
import type { ReplayReport } from '../lib/types'
import { Pill } from '../components/ui/Primitives'
import { Band, Callout, CodeBlock, CtaBand, DataTable, PageHero, Prose, StatBand } from './blocks'
import { MarketingPage } from './chrome'

const money = (value: number, currency: string): string =>
  `${currency} ${value.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
const pct = (part: number, whole: number): string => (whole === 0 ? '—' : `${((part / whole) * 100).toFixed(1)}%`)

/** Render the report as the one-page markdown artifact, matching the CLI's shape. */
function toMarkdown(r: ReplayReport): string {
  const m = (value: number) => money(value, r.assumptions.currency)
  const lines: string[] = [
    '# Relapse — counterfactual replay',
    '',
    `_Generated ${r.generatedAt} · ${r.records} incidents · source: ${r.source} · memory: ${r.memoryMode}_`,
    '',
    `Window: **${r.from.slice(0, 10)} → ${r.to.slice(0, 10)}**`,
    '',
    '| Metric | Value |',
    '| --- | --- |',
    `| Attempted remediations | ${r.totals.attempts} |`,
    `| That failed | ${r.totals.failures} |`,
    `| Successful fixes | ${r.totals.successes} |`,
    `| Repeated failed attempts (baseline) | ${r.totals.repeats} |`,
    `| Failures the guard would have stopped | **${r.totals.prevented}** |`,
    `| Working fixes the guard would also have stopped | ${r.totals.falseAlarm} |`,
    `| First-time failures (not preventable) | ${r.totals.newFailures} |`,
    `| Guard precision (prevented ÷ blocked) | ${pct(r.totals.prevented, r.totals.wouldBlock)} |`,
    '',
    '## Estimated savings',
    '',
    `Assumptions: **${r.assumptions.minutesPerAttempt} min/attempt**, **${m(r.assumptions.hourlyCost)}/hour**.`,
    '',
    `- Engineer-hours saved: **${r.savings.engineerHours.toFixed(1)} h**`,
    `- Cost avoided: **${m(r.savings.cost)}**`,
    '',
    '## By service',
    '',
    '| Service | Attempts | Failures | Repeated | Prevented | False alarm |',
    '| --- | ---: | ---: | ---: | ---: | ---: |',
    ...r.perService.map((s) => `| ${s.serviceId} | ${s.attempts} | ${s.failures} | ${s.repeats} | ${s.prevented} | ${s.falseAlarm} |`),
    '',
    '## Most-repeated failing actions',
    '',
    '| Action | Failures | Repeated | Prevented |',
    '| --- | ---: | ---: | ---: |',
    ...r.topFailingActions.map((a) => `| \`${a.action}\` | ${a.failures} | ${a.repeats} | ${a.prevented} |`),
    '',
  ]
  if (r.servicesWithoutRunbook.length) {
    lines.push(`Services with failures but no verified working fix: ${r.servicesWithoutRunbook.map((s) => `\`${s}\``).join(', ')}.`, '')
  }
  lines.push('## How to read this', '', ...r.notes.map((n) => `- ${n}`), '')
  return lines.join('\n')
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

/**
 * Counterfactual replay — the business-case surface.
 *
 * The numbers come from the live `/api/replay` endpoint, which replays the export
 * through the real guard on a throwaway bank. With no upload it runs the bundled
 * sample dataset; the reply is always labelled `sample` or `upload` so a visitor
 * can never mistake the sample for their own data.
 */
export function ReplayPage() {
  const [report, setReport] = useState<ReplayReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [minutes, setMinutes] = useState(15)
  const [cost, setCost] = useState(90)
  const [csv, setCsv] = useState<string | null>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const run = useCallback(async (body: { csv?: string; rows?: unknown[] }) => {
    setLoading(true)
    setError(null)
    try {
      const r = await api.replay({ ...body, minutesPerAttempt: minutes, hourlyCost: cost })
      setReport(r)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The replay failed.')
    } finally {
      setLoading(false)
    }
  }, [minutes, cost])

  // Load the bundled sample on first paint so the page is never blank.
  useEffect(() => {
    void run({})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onFile = async (file: File | undefined) => {
    if (!file) return
    const text = await file.text()
    setFileName(file.name)
    if (file.name.toLowerCase().endsWith('.json') || text.trimStart().startsWith('[')) {
      try {
        const rows = JSON.parse(text) as unknown[]
        setCsv(null)
        void run({ rows: Array.isArray(rows) ? rows : [] })
        return
      } catch {
        setError('That file is not valid JSON — expected an array of incident rows.')
        return
      }
    }
    setCsv(text)
    void run({ csv: text })
  }

  const rerun = () => (csv ? run({ csv }) : run({}))
  const useSample = () => {
    setCsv(null)
    setFileName(null)
    void run({})
  }
  const downloadMarkdown = () => {
    if (report) download('relapse-replay.md', toMarkdown(report), 'text/markdown')
  }

  return (
    <MarketingPage
      title="Replay"
      description="Replay your own incident history through Agent Guard and see which failed fixes it would have stopped — with editable, fully-shown assumptions."
    >
      <PageHero
        eyebrow="Business case"
        title={<>What would Agent Guard have <span className="gradient-text">stopped last quarter?</span></>}
        lead="Upload a chronological export of your incidents — each with the action that was tried and whether it actually worked — and Relapse replays it through Agent Guard as if the guard had been in the path of every action, all along. You get the failures it would have blocked, the working fixes it would also have stopped, and an engineer-hour estimate from assumptions you control and can see."
        meta={
          report ? (
            <div className="flex flex-wrap items-center gap-3">
              <Pill tone={report.source === 'sample' ? 'muted' : 'brand'} dot>
                {report.source === 'sample' ? 'Bundled sample dataset' : `Your upload · ${fileName ?? 'input'}`}
              </Pill>
              <Pill tone="muted">{report.records} incidents</Pill>
              <Pill tone="muted">memory · {report.memoryMode}</Pill>
            </div>
          ) : loading ? (
            <Pill tone="muted" dot>Running the guard over the sample history…</Pill>
          ) : null
        }
      />

      <Band
        eyebrow="Run the replay"
        title="Bring your own incidents, or start from the sample"
        lead="The export needs a timestamp, service, signature, version, the action tried and whether it worked. Column names are matched tolerantly (time/timestamp/date, fix/action/remediation, result/outcome, and so on), so most pager and issue-tracker exports work as-is."
      >
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-[.14em] text-faint">Minutes per attempt</span>
            <input
              type="number"
              min={1}
              max={240}
              value={minutes}
              onChange={(e) => setMinutes(Number(e.target.value))}
              className="input w-[140px]"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-[.14em] text-faint">Hourly cost (USD)</span>
            <input
              type="number"
              min={0}
              max={100000}
              value={cost}
              onChange={(e) => setCost(Number(e.target.value))}
              className="input w-[140px]"
            />
          </label>
          <button type="button" className="btn btn-primary" onClick={() => void rerun()} disabled={loading}>
            {loading ? <RefreshCw size={14} className="animate-spin" /> : <Play size={14} />}
            {loading ? 'Replaying…' : 'Re-run with these assumptions'}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => fileRef.current?.click()} disabled={loading}>
            <FileUp size={14} /> Upload CSV / JSON
          </button>
          {csv || fileName ? (
            <button type="button" className="btn btn-ghost" onClick={useSample} disabled={loading}>
              Use the sample
            </button>
          ) : null}
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.json,text/csv,application/json"
            className="hidden"
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
        </div>

        <div className="mt-6">
          <Callout tone="warn" title="This is a counterfactual, and the assumptions are yours">
            Nothing here is measured from a live deploy — it replays your history as if the guard had been enforcing. The engineer-hours and cost come from the two inputs above (defaults: 15 min/attempt, USD 90/hour); change them and the savings move. First-time failures are never counted as savings.
          </Callout>
        </div>

        {error && (
          <div className="mt-4">
            <Callout tone="warn" title="Replay failed">{error}</Callout>
          </div>
        )}
        {report?.parseErrors?.length ? (
          <div className="mt-4">
            <Callout tone="warn" title={`${report.parseErrors.length} row(s) skipped`}>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {report.parseErrors.map((e) => <li key={e}>{e}</li>)}
              </ul>
            </Callout>
          </div>
        ) : null}
      </Band>

      {report ? (
        <>
          <Band eyebrow="Headline" title="The counterfactual, in four numbers">
            <StatBand
              items={[
                { value: `${report.totals.prevented} / ${report.totals.failures}`, label: 'Failures the guard would have stopped' },
                { value: String(report.totals.falseAlarm), label: 'Working fixes it would also have stopped' },
                { value: pct(report.totals.prevented, report.totals.wouldBlock), label: 'Guard precision (prevented ÷ blocked)' },
                { value: `${report.savings.engineerHours.toFixed(1)} h`, label: `Engineer-hours saved · ${money(report.savings.cost, report.assumptions.currency)}` },
              ]}
            />
            <div className="mt-6 flex flex-wrap gap-3">
              <button type="button" className="btn btn-ghost" onClick={downloadMarkdown}>
                <Download size={14} /> Download the one-page report (.md)
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => report && download('relapse-replay.json', JSON.stringify(report, null, 2), 'application/json')}
              >
                <Download size={14} /> Download the raw report (.json)
              </button>
            </div>
          </Band>

          <Band eyebrow="By service" title="Where the repeats and the savings sit">
            <DataTable
              head={['Service', 'Attempts', 'Failures', 'Repeated', 'Prevented', 'False alarm']}
              rows={report.perService.map((s) => [
                s.serviceId,
                String(s.attempts),
                String(s.failures),
                String(s.repeats),
                String(s.prevented),
                String(s.falseAlarm),
              ])}
            />
          </Band>

          <Band eyebrow="By action" title="The fixes your team keeps re-trying">
            <DataTable
              head={['Action', 'Failures', 'Repeated', 'Prevented']}
              rows={report.topFailingActions.map((a) => [a.action, String(a.failures), String(a.repeats), String(a.prevented)])}
            />
            {report.servicesWithoutRunbook.length ? (
              <div className="mt-6">
                <Callout tone="info" title="Failures with no verified fix yet">
                  These services have recorded failures but no working remediation on any version, so the guard has nothing to promote — a runbook gap, not a guard decision: {report.servicesWithoutRunbook.map((s) => s).join(', ')}.
                </Callout>
              </div>
            ) : null}
          </Band>

          <Band eyebrow="How to read this" title="What each number means">
            <Prose>
              <ul>
                {report.notes.map((n) => <li key={n}>{n}</li>)}
              </ul>
            </Prose>
            <div className="mt-6">
              <CodeBlock>{`npm run replay                       # the bundled sample, writes docs/experiments/replay-<date>.md
npm run replay -- --file my-export.csv   # your own export
npm run replay -- --minutes 30 --cost 120  # different assumptions`}</CodeBlock>
            </div>
          </Band>
        </>
      ) : (
        <Band eyebrow="Result" title={loading ? 'Replaying…' : 'No report yet'}>
          <Callout tone="info" title="Run it yourself">
            {loading
              ? 'Replaying the bundled sample dataset through Agent Guard.'
              : 'Click "Re-run with these assumptions" to replay the bundled sample, or upload your own export.'}
          </Callout>
        </Band>
      )}

      <CtaBand
        title="This is the sales artifact — with your numbers in it."
        body="Export your last quarter of incidents, drop the CSV in, and Relapse shows what the guard would have stopped, what it would have cost, and where your runbooks have gaps."
        primary={{ label: 'See the evidence model', to: '/trust', primary: true }}
        secondary={{ label: 'Read the repeat benchmark', to: '/benchmark' }}
      />
    </MarketingPage>
  )
}
