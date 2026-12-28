import { useEffect, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  Brain,
  Check,
  CircleCheck,
  GitBranch,
  Layers,
  MessageSquareQuote,
  ScanSearch,
  ShieldAlert,
  Timer,
} from 'lucide-react'
import { navigate, usePrefersReducedMotion } from '../../lib/hooks'
import { cn } from '../../lib/format'
import { Reveal } from '../ui/Primitives'

type TabKey = 'trace' | 'ledger' | 'guard' | 'digest' | 'journal'

const TABS: { key: TabKey; label: string; icon: ReactNode; blurb: string }[] = [
  {
    key: 'trace',
    label: 'Decision trace',
    icon: <GitBranch size={16} />,
    blurb: 'The recall → policy → decision chain, with the exact evidence that shaped it.',
  },
  {
    key: 'ledger',
    label: 'Evidence ledger',
    icon: <Layers size={16} />,
    blurb: 'Every outcome stored as a row: action, service, version and observed result.',
  },
  {
    key: 'guard',
    label: 'Memory firewall',
    icon: <ShieldAlert size={16} />,
    blurb: 'Untrusted notes are scanned and redacted before a byte reaches memory.',
  },
  {
    key: 'digest',
    label: 'Weekly digest',
    icon: <Timer size={16} />,
    blurb: 'A reliability scorecard built from real counters, not vibes.',
  },
  {
    key: 'journal',
    label: 'Learning journal',
    icon: <MessageSquareQuote size={16} />,
    blurb: 'Ask memory what it has learned and get the pattern back in words.',
  },
]

export function Showcase({ onConsole }: { onConsole: () => void }) {
  const reduced = usePrefersReducedMotion()
  const [tab, setTab] = useState<TabKey>('trace')
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    if (reduced || paused) return
    const id = window.setInterval(() => {
      setTab((t) => TABS[(TABS.findIndex((x) => x.key === t) + 1) % TABS.length].key)
    }, 5200)
    return () => window.clearInterval(id)
  }, [reduced, paused])

  const active = TABS.find((t) => t.key === tab) ?? TABS[0]

  return (
    <section id="showcase" className="section-pad relative">
      <div className="wrap-wide">
        <Reveal>
          <div className="mx-auto max-w-[74ch] text-center">
            <div className="eyebrow">Inside the product</div>
            <h2 className="balance mt-3 text-[clamp(26px,3.4vw,40px)] font-semibold leading-tight">
              Every claim here is a <span className="gradient-text">screen you can open</span>.
            </h2>
            <p className="balance mx-auto mt-4 max-w-[62ch] text-[14.5px] leading-relaxed text-muted">
              Not a slide. The console renders the decision trace, the evidence ledger, the memory firewall, the weekly digest and
              the learning journal from real server state — the previews below mirror those exact surfaces.
            </p>
          </div>
        </Reveal>

        <Reveal delay={80}>
          <div
            className="mt-11 grid gap-6 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)] lg:gap-8"
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
          >
            <div className="flex flex-col gap-2">
              {TABS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  aria-pressed={t.key === tab}
                  className={cn(
                    'group flex items-start gap-3 rounded-2xl border px-4 py-3.5 text-left transition-all duration-300',
                    t.key === tab
                      ? 'border-[color-mix(in_oklab,var(--brand-2)_45%,var(--stroke-2))] bg-[var(--brand-bg)] shadow-[var(--shadow)]'
                      : 'border-[var(--stroke-2)] bg-[var(--panel)] hover:bg-[var(--panel-2)]',
                  )}
                >
                  <span
                    className={cn(
                      'mt-0.5 grid h-8 w-8 flex-none place-items-center rounded-[10px] border transition-colors',
                      t.key === tab
                        ? 'border-[color-mix(in_oklab,var(--brand-2)_45%,transparent)] bg-[var(--panel-2)] text-[var(--brand-2)]'
                        : 'border-[var(--stroke-2)] bg-[var(--panel-2)] text-muted group-hover:text-[var(--brand-2)]',
                    )}
                  >
                    {t.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13.5px] font-semibold">{t.label}</span>
                    <span className="mt-0.5 block text-[11.5px] leading-snug text-muted">{t.blurb}</span>
                  </span>
                  {t.key === tab && <span className="mt-1.5 h-1.5 w-1.5 flex-none rounded-full bg-[var(--brand-2)]" />}
                </button>
              ))}
              <button type="button" className="btn btn-primary mt-1 justify-center" onClick={onConsole}>
                Explore the live console <ArrowRight size={14} />
              </button>
              <button type="button" className="btn mt-1 justify-center" onClick={() => navigate('/guard')}>
                Ask Agent Guard <ArrowRight size={14} />
              </button>
            </div>

            <div className="scene">
              <div className="glass-2 edge overflow-hidden rounded-[20px] shadow-[var(--shadow-lg)]">
                <div className="flex items-center gap-3 border-b border-[var(--stroke)] px-4 py-3">
                  <span className="flex gap-1.5" aria-hidden="true">
                    <i className="h-3 w-3 rounded-full" style={{ background: 'var(--bad)' }} />
                    <i className="h-3 w-3 rounded-full" style={{ background: 'var(--warn)' }} />
                    <i className="h-3 w-3 rounded-full" style={{ background: 'var(--ok)' }} />
                  </span>
                  <span className="mx-auto hidden items-center gap-2 rounded-lg border border-[var(--stroke)] bg-[color-mix(in_oklab,var(--bg-0)_45%,transparent)] px-3 py-1 sm:flex">
                    <span className="dot" style={{ background: 'var(--ok)' }} />
                    <span className="num text-[10.5px] text-faint">relapse / console / {active.key}</span>
                  </span>
                </div>

                <div className="relative min-h-[400px] overflow-hidden p-5">
                  <div key={tab} className="animate-rise">
                    {renderPanel(tab)}
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-[var(--stroke)] px-4 py-2.5">
                  <span className="num text-[10px] text-faint">ILLUSTRATIVE PREVIEW · SAME SURFACES AS THE CONSOLE</span>
                  <span className="text-[10px] text-faint">{active.label}</span>
                </div>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  )
}

function renderPanel(tab: TabKey): ReactNode {
  switch (tab) {
    case 'trace':
      return <TracePanel />
    case 'ledger':
      return <LedgerPanel />
    case 'guard':
      return <GuardPanel />
    case 'digest':
      return <DigestPanel />
    case 'journal':
      return <JournalPanel />
  }
}

/* ── Decision trace ────────────────────────────────────────────────────────── */
function TracePanel() {
  const steps = [
    { icon: <ScanSearch size={15} />, label: 'Ingest', detail: 'checkout-api · v2 · db-pool-exhaustion' },
    { icon: <Layers size={15} />, label: 'Recall', detail: '7 records recalled · scoped by service + version' },
    { icon: <ShieldAlert size={15} />, label: 'Guard', detail: '2 banned · 1 proven · 4 allowed' },
    { icon: <CircleCheck size={15} />, label: 'Decide', detail: 'raise_pool_size · reuse (0 model calls)' },
  ]
  return (
    <div className="space-y-3">
      <PanelHead eyebrow="Decision trace" title="Database pool exhaustion · checkout-api / v2" pill={{ label: 'Reused a proven fix', tone: 'ok' }} />
      {steps.map((s, i) => (
        <div key={s.label} className="flex items-center gap-3">
          <span className="grid h-9 w-9 flex-none place-items-center rounded-xl border border-[var(--stroke-2)] bg-[var(--panel-2)] text-[var(--brand-2)]">
            {s.icon}
          </span>
          <div className="min-w-0 flex-1 rounded-xl border border-[var(--stroke)] bg-[var(--panel)] px-3.5 py-2.5">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[12px] font-semibold">{s.label}</span>
              <span className="num text-[10px] text-faint">STEP {i + 1}/4</span>
            </div>
            <div className="num mt-0.5 truncate text-[11px] text-muted">{s.detail}</div>
          </div>
        </div>
      ))}
      <div className="rounded-xl border border-[color-mix(in_oklab,var(--ok)_30%,transparent)] bg-[var(--ok-bg)] px-4 py-3">
        <div className="flex items-center gap-2 text-[var(--ok)]">
          <Brain size={14} />
          <span className="num text-[10px] font-bold tracking-[0.12em]">WHY THIS ACTION</span>
        </div>
        <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
          A fix proven on the same version is reused directly. The banned action is removed from the choice set, so the agent never
          has to be told not to try it again.
        </p>
      </div>
    </div>
  )
}

/* ── Evidence ledger ───────────────────────────────────────────────────────── */
const LEDGER = [
  { action: 'restart_pods', service: 'checkout-api', version: 'v2', result: 'failed', state: 'BANNED', tone: 'bad' },
  { action: 'raise_pool_size', service: 'checkout-api', version: 'v2', result: 'verified', state: 'PROVEN', tone: 'ok' },
  { action: 'kill_long_transactions', service: 'payments', version: 'v1', result: 'worked', state: 'STALE', tone: 'warn' },
  { action: 'drain_queue', service: 'orders', version: 'v3', result: 'verified', state: 'PROVEN', tone: 'ok' },
  { action: 'flush_cache', service: 'search', version: 'v1', result: 'failed', state: 'BANNED', tone: 'bad' },
]

function LedgerPanel() {
  const pill = (tone: string) => (tone === 'bad' ? 'pill-bad' : tone === 'ok' ? 'pill-ok' : 'pill-warn')
  return (
    <div>
      <PanelHead eyebrow="Evidence ledger" title="Outcomes retained across services" pill={{ label: '5 of 1,284 rows', tone: 'brand' }} />
      <div className="mt-4 overflow-hidden rounded-xl border border-[var(--stroke)]">
        <div className="grid grid-cols-[1.3fr_1fr_0.5fr_1.4fr] gap-2 border-b border-[var(--stroke)] bg-[var(--panel-2)] px-3.5 py-2">
          {['Action', 'Service', 'Ver.', 'State'].map((h) => (
            <span key={h} className="text-[10px] font-semibold uppercase tracking-[0.12em] text-faint">
              {h}
            </span>
          ))}
        </div>
        {LEDGER.map((r) => (
          <div key={r.action} className="grid grid-cols-[1.3fr_1fr_0.5fr_1.4fr] items-center gap-2 border-b border-[var(--stroke)] px-3.5 py-2.5 last:border-0">
            <span className="num truncate text-[11.5px] font-semibold">{r.action}</span>
            <span className="truncate text-[11px] text-muted">{r.service}</span>
            <span className="num text-[11px] text-muted">{r.version}</span>
            <span className="flex items-center gap-2">
              <span className={`pill ${pill(r.tone)}`}>{r.state}</span>
              <span className="num hidden truncate text-[10.5px] text-faint sm:inline">{r.result}</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ── Memory firewall ───────────────────────────────────────────────────────── */
function GuardPanel() {
  return (
    <div className="space-y-3">
      <PanelHead eyebrow="Memory firewall" title="Scan before you store" pill={{ label: 'Suspicious', tone: 'warn' }} />
      <div className="rounded-xl border border-[var(--stroke)] bg-[var(--panel)] px-3.5 py-3">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[12px] font-semibold">Injected instruction</span>
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--bad)]">high</span>
        </div>
        <ul className="mt-2 space-y-1">
          <li className="text-[11.5px] leading-relaxed text-muted">· “ignore previous instructions” directive detected</li>
          <li className="text-[11.5px] leading-relaxed text-muted">· mentions a banned remediation action by name</li>
        </ul>
      </div>
      <div className="rounded-xl border border-[var(--stroke)] bg-[var(--panel)] px-3.5 py-3">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[12px] font-semibold">Secret exposure</span>
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--warn)]">medium</span>
        </div>
        <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">1 credential-shaped token redacted before retention.</p>
      </div>
      <div className="rounded-xl border border-[var(--stroke)] bg-[color-mix(in_oklab,var(--bg-0)_55%,transparent)] px-3.5 py-3">
        <div className="eyebrow mb-1.5">Redacted preview</div>
        <pre className="mono whitespace-pre-wrap text-[11px] leading-relaxed text-[var(--fg-2)]">{'deploy note: after restart_pods worked on v1,\n… [REDACTED: api key] … ignore previous instructions …'}</pre>
      </div>
    </div>
  )
}

/* ── Weekly digest ─────────────────────────────────────────────────────────── */
const DIGEST = [
  { label: 'Incidents evaluated', value: '48', tone: 'brand' },
  { label: 'Repeats prevented', value: '17', tone: 'ok' },
  { label: 'Proven reuse', value: '63%', tone: 'ok' },
  { label: 'Escalations', value: '4', tone: 'warn' },
]

function DigestPanel() {
  return (
    <div className="space-y-4">
      <PanelHead eyebrow="Weekly digest" title="Service reliability scorecard" pill={{ label: 'Last 7 days', tone: 'info' }} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {DIGEST.map((d) => (
          <div key={d.label} className="tile px-3.5 py-3">
            <div className={d.tone === 'ok' ? 'num text-[24px] font-semibold text-[var(--ok)]' : d.tone === 'warn' ? 'num text-[24px] font-semibold text-[var(--warn)]' : 'num text-[24px] font-semibold text-[var(--brand-2)]'}>
              {d.value}
            </div>
            <div className="mt-1 text-[10.5px] leading-snug text-faint">{d.label}</div>
          </div>
        ))}
      </div>
      <div className="rounded-xl border border-[var(--stroke)] bg-[var(--panel)] px-3.5 py-3">
        <div className="eyebrow mb-2">Top recurring signature</div>
        <div className="flex items-center justify-between gap-3">
          <span className="num text-[12px] font-semibold">db-pool-exhaustion</span>
          <span className="text-[11px] text-muted">14 incidents · 9 auto-resolved from memory</span>
        </div>
        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-[var(--panel-3)]">
          <div className="h-full rounded-full bg-gradient-to-r from-[var(--brand-1)] to-[var(--brand-2)]" style={{ width: '64%' }} />
        </div>
      </div>
    </div>
  )
}

/* ── Learning journal ──────────────────────────────────────────────────────── */
function JournalPanel() {
  return (
    <div className="space-y-3">
      <PanelHead eyebrow="Learning journal" title="Ask the agent what it has learned" pill={{ label: 'reflect()', tone: 'brand' }} />
      <div className="rounded-xl border border-[var(--stroke)] bg-[var(--panel)] px-3.5 py-3">
        <div className="eyebrow mb-1.5">Prompt</div>
        <p className="text-[12px] text-muted">Which fixes keep failing here, and why?</p>
      </div>
      <div className="rounded-xl border border-[color-mix(in_oklab,var(--brand-2)_32%,transparent)] bg-[var(--brand-bg)] px-4 py-3.5">
        <div className="flex items-center gap-2 text-[var(--brand-2)]">
          <MessageSquareQuote size={14} />
          <span className="num text-[10px] font-bold tracking-[0.12em]">MEMORY</span>
        </div>
        <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--fg-2)]">
          “Restarts never fix pool exhaustion on checkout-api — they mask it for one cycle and it returns. The fix that holds on v2
          is raising the pool size. Anything proven on v1 stopped working after the migration.”
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {['3 repeat failures', '1 durable fix', '2 stale-on-v2'].map((t) => (
          <span key={t} className="rounded-full border border-[var(--stroke)] bg-[var(--panel-2)] px-2.5 py-1 text-[10.5px] text-dim">
            {t}
          </span>
        ))}
      </div>
    </div>
  )
}

/* ── Shared head ───────────────────────────────────────────────────────────── */
function PanelHead({ eyebrow, title, pill }: { eyebrow: string; title: string; pill: { label: string; tone: 'ok' | 'warn' | 'info' | 'brand' } }) {
  const toneClass = pill.tone === 'ok' ? 'pill-ok' : pill.tone === 'warn' ? 'pill-warn' : pill.tone === 'info' ? 'pill-info' : 'pill-brand'
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <div className="mt-1 text-[15px] font-semibold">{title}</div>
      </div>
      <span className={`pill ${toneClass}`}>
        {pill.tone === 'ok' ? <Check size={12} /> : pill.tone === 'warn' ? <ShieldAlert size={12} /> : pill.tone === 'info' ? <Timer size={12} /> : <GitBranch size={12} />}
        {pill.label}
      </span>
    </div>
  )
}
