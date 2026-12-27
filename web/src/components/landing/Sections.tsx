import { useEffect, useState } from 'react'
import {
  AlertOctagon,
  ArrowRight,
  Cloud,
  CreditCard,
  DatabaseZap,
  HeartPulse,
  ShieldAlert,
  ShieldCheck,
  ScanSearch,
  Brain,
  CircleCheck,
  Database,
  GitBranch,
  Layers,
  MessageSquareQuote,
  Play,
  Repeat,
  RotateCcw,
  Timer,
  Wrench,
} from 'lucide-react'
import { api } from '../../lib/api'
import { useApp } from '../../lib/app-context'
import { useReveal } from '../../lib/hooks'
import type { FirewallReport, ScenarioRun } from '../../lib/types'
import { ScenarioView } from '../console/ScenarioView'
import { Panel, Reveal } from '../ui/Primitives'

export function Sections({ onConsole }: { onConsole: () => void }) {
  return (
    <>
      <ProblemSection />
      <MemorySection />
      <HowSection />
      <ProofSection />
      <UseCasesSection />
      <DemoSection onConsole={onConsole} />
      <FirewallSection onConsole={onConsole} />
      <WhySection />
      <Footer onConsole={onConsole} />
    </>
  )
}

/* ── Section chrome ────────────────────────────────────────────────────────── */
function Section({
  id,
  eyebrow,
  title,
  lead,
  children,
  className,
}: {
  id?: string
  eyebrow: string
  title: React.ReactNode
  lead?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <section id={id} className={className} style={{ paddingTop: 96, paddingBottom: 20 }}>
      <div className="wrap-wide">
        <Reveal>
          <div className="mx-auto flex max-w-[74ch] flex-col items-center text-center">
            <div className="eyebrow">{eyebrow}</div>
            <span className="my-3.5 h-px w-14 rounded-full bg-gradient-to-r from-transparent via-[var(--brand-2)] to-transparent" />
            <h2 className="balance text-[clamp(26px,3.4vw,40px)] font-semibold leading-tight">{title}</h2>
            {lead && <p className="balance mx-auto mt-4 max-w-[62ch] text-[14.5px] leading-relaxed text-muted">{lead}</p>}
          </div>
        </Reveal>
        <div style={{ marginTop: 44 }}>{children}</div>
      </div>
    </section>
  )
}

/* ── 1. The problem ────────────────────────────────────────────────────────── */
function ProblemSection() {
  const pains = [
    {
      icon: <Repeat size={17} />,
      title: 'The same incident, twice',
      body: 'An engineer finds the fix at 3 a.m., writes it in a postmortem nobody re-reads, and six weeks later a different on-call picks the exact same wrong action.',
    },
    {
      icon: <GitBranch size={17} />,
      title: 'The fix that stopped working',
      body: 'A remediation that worked perfectly on v1 makes things worse after the platform ships v2. Nothing in the tooling notices the regression.',
    },
    {
      icon: <AlertOctagon size={17} />,
      title: 'Knowledge stuck in one service',
      body: 'The payments team solved pool exhaustion in March. The inventory team rediscovers it from scratch in June, because nothing carries over.',
    },
  ]

  return (
    <Section
      id="problem"
      eyebrow="The problem"
      title={
        <>
          Incidents don’t repeat because engineers forget.
          <br />
          <span className="text-dim">They repeat because the system does.</span>
        </>
      }
      lead="A stateless agent — and honestly, a tired human — starts every incident from zero. It has the runbook, but it does not have the history."
    >
      <div className="grid gap-5 md:grid-cols-3">
        {pains.map((p, i) => (
          <Reveal key={p.title} delay={i * 90}>
            <Panel icon={p.icon} title={p.title} className="h-full" bodyClassName="px-5 pb-5 pt-0">
              <p className="text-[13px] leading-relaxed text-muted">{p.body}</p>
            </Panel>
          </Reveal>
        ))}
      </div>
    </Section>
  )
}

/* ── 2. Hindsight memory ───────────────────────────────────────────────────── */
const VERBS = [
  {
    icon: <Database size={16} />,
    verb: 'createBank',
    tone: 'brand' as const,
    title: 'Give the agent a long-term bank',
    body: 'A named memory bank with a mission and a disposition (skeptical, literal, low-empathy) — the personality of a senior SRE who trusts evidence.',
    code: `await client.createBank(bankId, {\n  mission: 'Remember which fixes failed.',\n  disposition: { skepticism: 4, literalism: 5 },\n})`,
  },
  {
    icon: <Layers size={16} />,
    verb: 'retain',
    tone: 'ok' as const,
    title: 'Write down what actually happened',
    body: 'Every outcome is retained with structured tags and metadata — service, signature, version, action, outcome — so it can be filtered, not just vibe-searched.',
    code: `await client.retain(bankId, text, {\n  tags: ['sig:db-pool-exhaustion', 'ver:v2'],\n  metadata: { action, outcome, version },\n})`,
  },
  {
    icon: <Brain size={16} />,
    verb: 'recall',
    tone: 'info' as const,
    title: 'Pull the relevant history, scoped',
    body: 'Before choosing, the agent recalls outcomes for this signature, then applies service and version policy. Known failures are blocked; a fix proven on the same version can be reused without an LLM call.',
    code: `const hits = await client.recall(bankId, query, {\n  tags: ['sig:db-pool-exhaustion'],\n  tagsMatch: 'any', budget: 'mid',\n})`,
  },
  {
    icon: <MessageSquareQuote size={16} />,
    verb: 'reflect',
    tone: 'warn' as const,
    title: 'Ask memory what it has learned',
    body: 'Reflect turns a pile of outcomes into an actual lesson — “restarts never fix pool exhaustion here” — which we surface as the agent’s on-call journal.',
    code: `const { text } = await client.reflect(bankId,\n  'Which fixes keep failing, and why?')`,
  },
]

function MemorySection() {
  return (
    <Section
      id="memory"
      eyebrow="The memory layer"
      title={
        <>
          Hindsight gives the agent a memory that <span className="gradient-text">outlives the incident</span>.
        </>
      }
      lead="Four verbs do all the work. The agent writes every verified outcome, reads the ones that matter for this exact version, and can be asked to reflect on the pattern."
    >
      <div className="grid gap-5 md:grid-cols-2">
        {VERBS.map((v, i) => (
          <Reveal key={v.verb} delay={i * 80}>
            <Panel
              icon={v.icon}
              title={
                <span className="flex items-center gap-2.5">
                  <span className="num gradient-text text-[13px] font-semibold">{v.verb}()</span>
                  <span className="text-[var(--fg-3)]">·</span>
                  <span className="text-[14px]">{v.title}</span>
                </span>
              }
              className="h-full"
              bodyClassName="px-5 pb-5 pt-0"
            >
              <p className="text-[13px] leading-relaxed text-muted">{v.body}</p>
              <pre className="mono mt-4 overflow-x-auto rounded-[12px] border border-[var(--stroke)] bg-[color-mix(in_oklab,var(--bg-0)_60%,transparent)] p-3.5 text-[11.5px] leading-relaxed text-[var(--fg-2)]">
                {v.code}
              </pre>
            </Panel>
          </Reveal>
        ))}
      </div>

      <Reveal delay={140}>
        <div className="mt-5">
          <Panel
            icon={<Wrench size={16} />}
            title="Belt and braces: a deterministic ledger"
            subtitle="Semantic recall can be fuzzy. A miss here means a human gets paged."
            bodyClassName="px-5 pb-5 pt-0"
          >
            <p className="max-w-[80ch] text-[13px] leading-relaxed text-muted">
              Alongside Hindsight we mirror every outcome into an exact, append-only in-process ledger. It provides deterministic bans
              while the server process is running; it is not durable across restarts. Hindsight is the long-term store, and
              recalled history is semantic rather than a formal exact-query guarantee.
            </p>
          </Panel>
        </div>
      </Reveal>
    </Section>
  )
}

/* ── 3. How it works ───────────────────────────────────────────────────────── */
const STEPS = [
  {
    n: '01',
    icon: <Timer size={16} />,
    title: 'Ingest the incident',
    body: 'Service, failing signature and the version that is running right now. The version is the hinge the whole system turns on.',
  },
  {
    n: '02',
    icon: <Brain size={16} />,
    title: 'Recall, then guard',
    body: 'Pull the scoped history. Build the banned / proven / stale sets. If there is a proven fix for this exact version, take it — no model call, no tokens.',
  },
  {
    n: '03',
    icon: <Wrench size={16} />,
    title: 'Decide, remembering',
    body: 'Otherwise ask the model — armed with the forbidden list and the team’s postmortem notes — to pick the least-suspicious remaining action. Escalate after three strikes.',
  },
  {
    n: '04',
    icon: <CircleCheck size={16} />,
    title: 'Verify, retain, transfer',
    body: 'Record what the agent chose and how it turned out. The next version bump invalidates stale fixes automatically; the next service inherits them for free.',
  },
]

function HowSection() {
  return (
    <Section
      id="how"
      eyebrow="How it works"
      title="A decision loop that closes the loop on itself"
      lead="Nothing here is a trick. The agent only ever learns what it could have observed on call — it never peeks at ground truth."
    >
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {STEPS.map((s, i) => (
          <Reveal key={s.n} delay={i * 80}>
            <Panel className="h-full" bodyClassName="px-5 pb-5 pt-4">
              <div className="flex items-center justify-between">
                <span className="grid h-9 w-9 place-items-center rounded-[11px] border border-[var(--stroke-2)] bg-[var(--panel-2)] text-[var(--brand-2)]">
                  {s.icon}
                </span>
                <span className="num text-[26px] font-semibold leading-none text-[var(--stroke-3)]">{s.n}</span>
              </div>
              <h3 className="mt-4 text-[15px] font-semibold">{s.title}</h3>
              <p className="mt-2 text-[12.5px] leading-relaxed text-muted">{s.body}</p>
            </Panel>
          </Reveal>
        ))}
      </div>
    </Section>
  )
}

/* ── 3b. Built for real systems ───────────────────────────────────────────── */
const GUARANTEES = [
  { icon: <GitBranch size={17} />, title: 'Version-scoped answers', body: 'A fix is only reused for the service and the version where it was actually observed. A success on v1 is not a promise on v2.' },
  { icon: <ShieldAlert size={17} />, title: 'Deterministic bans', body: 'An action that failed is removed from the agent’s choice set, not merely ranked lower. It cannot be selected by accident.' },
  { icon: <ShieldCheck size={17} />, title: 'Human approval gate', body: 'Relapse recommends and explains. An operator approves before anything is allowed to change a production system.' },
  { icon: <Layers size={17} />, title: 'Auditable traces', body: 'Every decision records what was recalled, what was excluded and why, so the reasoning can be reviewed after the fact.' },
]

const STACK = [
  'Kubernetes',
  'PostgreSQL',
  'Kafka',
  'Redis',
  'gRPC',
  'Terraform',
  'Datadog',
  'PagerDuty',
  'Slack',
  'GitHub Actions',
  'ArgoCD',
  'OpenTelemetry',
]

function ProofSection() {
  return (
    <Section
      id="proof"
      eyebrow="Built for real systems"
      title={<>Runs where incidents <span className="gradient-text">actually happen</span>.</>}
      lead="Relapse sits beside the tooling an on-call already uses. It carries the operational history those tools throw away, and it stays on the advisory side of the line."
    >
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {GUARANTEES.map((g, i) => (
          <Reveal key={g.title} delay={i * 70}>
            <div className="tile lift spotlight group h-full p-5">
              <span className="grid h-10 w-10 place-items-center rounded-xl border border-[var(--stroke-2)] bg-[var(--panel-2)] text-[var(--brand-2)]">
                {g.icon}
              </span>
              <h3 className="mt-4 text-[15px] font-semibold">{g.title}</h3>
              <p className="mt-2 text-[12.5px] leading-[1.75] text-muted">{g.body}</p>
            </div>
          </Reveal>
        ))}
      </div>

      <Reveal delay={120}>
        <div className="marquee-wrap clip-fade mt-6 border-y border-[var(--stroke)] py-3.5">
          <div className="marquee gap-3">
            {[...STACK, ...STACK].map((s, i) => (
              <span
                key={`${s}-${i}`}
                className="flex items-center gap-2 whitespace-nowrap rounded-full border border-[var(--stroke)] bg-[var(--panel)] px-3.5 py-1.5 text-[11.5px] font-medium text-dim"
              >
                <span className="dot" style={{ background: 'var(--brand-2)', opacity: 0.7 }} />
                {s}
              </span>
            ))}
          </div>
        </div>
      </Reveal>

      <Reveal delay={160}>
        <div className="mt-5 flex items-start gap-3 rounded-2xl border border-[color-mix(in_oklab,var(--stroke-2)_60%,transparent)] bg-[var(--panel)] px-5 py-4">
          <ShieldCheck size={17} className="mt-0.5 shrink-0 text-[var(--ok)]" />
          <p className="text-[12px] leading-relaxed text-muted">
            <strong className="text-[var(--fg)]">Ecosystem targets, not shipping connectors.</strong> These are the systems Relapse is
            designed to accompany. Today it evaluates synthetic incidents and produces operator-facing recommendations; the live
            adapters are on the roadmap, not in the box.
          </p>
        </div>
      </Reveal>
    </Section>
  )
}

/* ── 4. Real-world applications ───────────────────────────────────────────── */
const USE_CASES = [
  {
    icon: <Cloud size={18} />,
    label: 'Cloud & SRE operations',
    title: 'Stop repeating failed runbook actions.',
    body: 'Carry evidence across recurring database saturation, queue backlogs, deploy regressions and service restarts. Keep recommendations version-aware and require human approval before any real change.',
    tags: ['Kubernetes', 'Databases', 'Deployments'],
  },
  {
    icon: <CreditCard size={18} />,
    label: 'Payments & fintech',
    title: 'Preserve operational lessons around critical flows.',
    body: 'Remember which mitigations helped with payment API latency, downstream timeouts, idempotency conflicts and reconciliation backlogs. Relapse can support the operators protecting transaction systems; it does not move money.',
    tags: ['Payment APIs', 'Queues', 'Reconciliation'],
  },
  {
    icon: <DatabaseZap size={18} />,
    label: 'Data platforms',
    title: 'Learn from pipeline and storage incidents.',
    body: 'Retain outcomes for ingestion lag, replication delay, schema changes and storage pressure. Transfer relevant evidence between services while checking version and service context.',
    tags: ['Pipelines', 'Warehouses', 'Storage'],
  },
  {
    icon: <ShieldCheck size={18} />,
    label: 'Security operations',
    title: 'Make incident response more evidence-aware.',
    body: 'Keep a traceable history of analyst-approved responses to recurring infrastructure alerts and suspicious service behaviour. Escalate when evidence is weak; never autonomously isolate production systems.',
    tags: ['SOC workflows', 'Audit trails', 'Escalation'],
  },
  {
    icon: <HeartPulse size={18} />,
    label: 'Healthcare infrastructure',
    title: 'Protect the systems clinicians depend on.',
    body: 'Support the reliability teams maintaining appointment, records and monitoring platforms by retaining infrastructure incident lessons. This is operational resilience, not diagnosis or clinical decision-making.',
    tags: ['EHR uptime', 'Scheduling', 'Monitoring'],
  },
]

function UseCasesSection() {
  return (
    <Section
      id="applications"
      eyebrow="Where this becomes useful"
      title={<>Institutional memory for systems that <span className="gradient-text">cannot afford repeat mistakes.</span></>}
      lead="Relapse is an operational decision-support layer. It is most useful where incidents recur, service versions drift, and the cost of rediscovering a fix is high."
    >
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {USE_CASES.map((item, index) => (
          <Reveal key={item.label} delay={index * 65}>
            <article className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-[var(--stroke-2)] bg-[var(--panel)] p-5 transition-all duration-300 hover:-translate-y-1 hover:border-[color-mix(in_oklab,var(--brand-2)_45%,var(--stroke-2))] hover:bg-[var(--panel-2)] hover:shadow-[var(--shadow-lg)]">
              <div className="pointer-events-none absolute -right-12 -top-12 h-32 w-32 rounded-full bg-[var(--brand-bg)] opacity-0 blur-2xl transition-opacity duration-300 group-hover:opacity-100" />
              <div className="relative flex items-center justify-between">
                <span className="grid h-10 w-10 place-items-center rounded-xl border border-[var(--stroke-2)] bg-[var(--panel-2)] text-[var(--brand-2)]">{item.icon}</span>
                <span className="num text-[10px] text-faint">0{index + 1}</span>
              </div>
              <div className="relative mt-5 text-[10px] font-semibold uppercase tracking-[.16em] text-[var(--brand-2)]">{item.label}</div>
              <h3 className="relative mt-2 text-[18px] font-semibold leading-snug">{item.title}</h3>
              <p className="relative mt-3 flex-1 text-[12.5px] leading-[1.8] text-muted">{item.body}</p>
              <div className="relative mt-5 flex flex-wrap gap-1.5">
                {item.tags.map((tag) => <span key={tag} className="rounded-full border border-[var(--stroke)] bg-[var(--panel-2)] px-2.5 py-1 text-[10px] text-dim">{tag}</span>)}
              </div>
            </article>
          </Reveal>
        ))}
      </div>
      <div className="mt-5 rounded-2xl border border-[color-mix(in_oklab,var(--warn)_28%,var(--stroke))] bg-[var(--warn-bg)] px-5 py-4">
        <div className="flex items-start gap-3"><ShieldCheck size={17} className="mt-0.5 shrink-0 text-[var(--warn)]" /><p className="text-[12px] leading-relaxed text-muted"><strong className="text-[var(--fg)]">Safety boundary:</strong> these are application paths, not deployed integrations. The current Relapse build evaluates synthetic incidents and provides operator-facing decision support; it does not execute remediation against live systems.</p></div>
      </div>
    </Section>
  )
}

/* ── 5. Live demo ──────────────────────────────────────────────────────────── */
function DemoSection({ onConsole }: { onConsole: () => void }) {
  const { scenarios, config } = useApp()
  const [run, setRun] = useState<ScenarioRun | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [scenarioId, setScenarioId] = useState('')
  const { ref } = useReveal(0.05)
  const active = scenarios.find((scenario) => scenario.id === scenarioId) ?? scenarios[0]

  const play = () => {
    if (!active || loading) return
    setLoading(true)
    setError(null)
    api
      .scenario(active.id)
      .then(setRun)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false))
  }

  const startFresh = () => {
    if (loading) return
    setError(null)
    setRun(null)
    api.demoFresh().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }

  return (
    <Section
      id="demo"
      eyebrow="See it happen"
      title={
        <>
          Same incidents. Same model. <span className="gradient-text">Different memory.</span>
        </>
      }
      lead={
        <>
          We replay a scripted timeline twice — once with a stateless agent, once with Hindsight — and compare the outcome on
          every single incident. {config?.offline && 'Running offline: no API keys needed, the deterministic engine stands in for Hindsight and the LLM.'}
        </>
      }
    >
      <div ref={ref}>
        <div className="mb-5 flex flex-wrap items-center justify-center gap-3">
          {scenarios.map((s) => (
            <button key={s.id} type="button" aria-pressed={s.id === active?.id} onClick={() => { setScenarioId(s.id); setRun(null); setError(null) }} className={s.id === active?.id ? 'rounded-full border border-[color-mix(in_oklab,var(--brand-2)_55%,transparent)] bg-[var(--brand-bg)] px-3 py-2 text-[11px] font-semibold text-[var(--brand-2)]' : 'rounded-full border border-[var(--stroke-2)] bg-[var(--panel)] px-3 py-2 text-[11px] font-medium text-muted transition-colors hover:bg-[var(--panel-2)]'}>
              {s.name} · {s.size} incidents
            </button>
          ))}
          <button type="button" className="btn btn-sm btn-primary" onClick={play} disabled={loading || !active}>
            <Play size={13} /> {loading ? 'Running…' : run ? 'Run again' : 'Run comparison'}
          </button>
          <button type="button" className="btn btn-sm" onClick={startFresh} disabled={loading}>
            <RotateCcw size={13} /> Start fresh
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={onConsole}>
            Full console <ArrowRight size={13} />
          </button>
        </div>

        {loading && !run && <Panel className="mx-auto max-w-[760px]" bodyClassName="px-6 py-8"><div className="flex items-center gap-3"><span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[var(--brand-2)]" /><div><div className="text-sm font-semibold">Replaying the incident timeline</div><p className="mt-1 text-xs text-muted">Running the stateless baseline and memory-backed agent against the same incidents. This can take a few seconds.</p></div></div><div className="mt-5 h-1.5 overflow-hidden rounded-full bg-[var(--panel-3)]"><div className="h-full w-1/3 animate-[progress_1.4s_ease-in-out_infinite] rounded-full bg-gradient-to-r from-[var(--brand-1)] to-[var(--brand-3)]" /></div></Panel>}
        {error && <Panel className="mx-auto max-w-[60ch] text-center" bodyClassName="px-5 py-6"><p role="alert" className="text-[13px] text-[var(--bad)]">{error}</p></Panel>}
        {run && <div style={{ opacity: loading ? 0.55 : 1, transition: 'opacity .3s' }}><ScenarioView run={run} /></div>}
        {!run && !loading && !error && <Panel className="mx-auto max-w-[760px]" bodyClassName="px-6 py-8"><div className="mx-auto max-w-[520px] text-center"><div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border border-[var(--stroke-2)] bg-[var(--brand-bg)] text-[var(--brand-2)]"><Play size={19} /></div><h3 className="mt-4 text-lg font-semibold">The evaluation is ready</h3><p className="mt-2 text-[12.5px] leading-relaxed text-muted">Choose a timeline and run the comparison to see how prior outcomes change later decisions. Results appear here with metrics and incident-level traces.</p><button type="button" className="btn btn-primary mt-5" onClick={play} disabled={!active}>Run the evaluation <ArrowRight size={14} /></button></div></Panel>}
      </div>
    </Section>
  )
}

/* ── 5b. Memory firewall: scan before you store ───────────────────────────── */
const VERDICT: Record<FirewallReport['verdict'], { pill: string; label: string; blurb: string }> = {
  clean: { pill: 'pill-ok', label: 'Clean', blurb: 'Nothing above a low-severity flag matched. Safe to store.' },
  suspicious: { pill: 'pill-warn', label: 'Suspicious', blurb: 'Medium-severity signals matched. Look before you store.' },
  malicious: { pill: 'pill-bad', label: 'Malicious', blurb: 'A high-severity signal matched. Do not store this as-is.' },
}

const SEVERITY_TONE: Record<'low' | 'medium' | 'high', string> = {
  low: 'text-faint',
  medium: 'text-[var(--warn)]',
  high: 'text-[var(--bad)]',
}

function FirewallSection({ onConsole }: { onConsole: () => void }) {
  const [samples, setSamples] = useState<{ label: string; text: string }[]>([])
  const [text, setText] = useState('')
  const [report, setReport] = useState<FirewallReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const scan = (value: string) => {
    const trimmed = value.trim()
    if (!trimmed) return
    setLoading(true)
    setError(null)
    api
      .firewallScan(trimmed)
      .then(setReport)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    api
      .firewallSamples()
      .then((r) => {
        const list = r.samples ?? []
        setSamples(list)
        const first = list.find((s) => s.label !== 'Clean note') ?? list[0]
        if (first) {
          setText(first.text)
          scan(first.text)
        }
      })
      .catch(() => {
        setSamples([])
      })
    // Run once on mount: fetch the samples and scan the first one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const active = report ? VERDICT[report.verdict] : null

  return (
    <Section
      id="firewall"
      eyebrow="Before you store"
      title={<>Scan before you <span className="gradient-text">store.</span></>}
      lead="A postmortem note, a Slack message or a tool's output can be written by anyone — or by a prompt-injected agent. Score it for the attack classes the Integrity lab is built around, with the exact pattern that matched, before a single byte reaches memory."
    >
      <Reveal>
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <Panel
            icon={<ScanSearch size={16} />}
            title="Untrusted text"
            subtitle="Pick a sample or paste your own — nothing here is stored."
            bodyClassName="px-5 pb-5 pt-0"
          >
            <div className="flex flex-wrap gap-1.5">
              {samples.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => {
                    setText(s.text)
                    scan(s.text)
                  }}
                  className="rounded-full border border-[var(--stroke-2)] bg-[var(--panel)] px-2.5 py-1 text-[10.5px] font-medium text-muted transition-colors hover:bg-[var(--panel-2)] hover:text-[var(--fg)]"
                >
                  {s.label}
                </button>
              ))}
            </div>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={6}
              spellCheck={false}
              aria-label="Text to scan"
              className="mono mt-4 w-full resize-y rounded-[12px] border border-[var(--stroke)] bg-[color-mix(in_oklab,var(--bg-0)_60%,transparent)] p-3.5 text-[12px] leading-relaxed text-[var(--fg-2)] outline-none focus:border-[color-mix(in_oklab,var(--brand-2)_55%,transparent)]"
            />
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => scan(text)} disabled={loading || !text.trim()}>
                <ScanSearch size={13} /> {loading ? 'Scanning…' : 'Scan'}
              </button>
              <span className="text-[11px] text-faint">Heuristic guardrail — every reason is a pattern you can check by hand.</span>
            </div>
          </Panel>

          <Panel
            icon={<ShieldAlert size={16} />}
            title="Firewall verdict"
            subtitle="What would happen to this text at the memory boundary."
            bodyClassName="px-5 pb-5 pt-0"
          >
            {error && <p role="alert" className="text-[13px] text-[var(--bad)]">{error}</p>}
            {!error && !report && <p className="text-[13px] text-muted">{loading ? 'Scanning…' : 'Choose a sample to see the verdict.'}</p>}
            {report && active && (
              <div>
                <div className="flex flex-wrap items-center gap-3">
                  <span className={`pill ${active.pill}`}>{active.label}</span>
                  <span className="text-[12px] text-muted">{active.blurb}</span>
                  <span className="ml-auto text-[11px] text-faint">{report.length} chars</span>
                </div>

                <div className="mt-4 space-y-2">
                  {report.findings.length === 0 && <p className="text-[12.5px] text-muted">No attack class matched.</p>}
                  {report.findings.map((f) => (
                    <div key={f.class} className="rounded-xl border border-[var(--stroke)] bg-[var(--panel)] px-3.5 py-3">
                      <div className="flex items-center justify-between gap-3">
                        <span className="num text-[12px] font-semibold">{f.class}</span>
                        <span className={`text-[10px] font-semibold uppercase tracking-[.14em] ${SEVERITY_TONE[f.severity]}`}>{f.severity}</span>
                      </div>
                      <ul className="mt-2 space-y-1">
                        {f.reasons.map((reason, i) => (
                          <li key={i} className="text-[11.5px] leading-relaxed text-muted">· {reason}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>

                <div className="mt-4">
                  <div className="eyebrow mb-2">Redacted preview {report.redactionCount > 0 && <span className="text-faint">· {report.redactionCount} secret{report.redactionCount === 1 ? '' : 's'} removed</span>}</div>
                  <pre className="mono max-h-[160px] overflow-auto whitespace-pre-wrap rounded-[12px] border border-[var(--stroke)] bg-[color-mix(in_oklab,var(--bg-0)_60%,transparent)] p-3.5 text-[11.5px] leading-relaxed text-[var(--fg-2)]">{report.redactedPreview}</pre>
                </div>

                <div className="mt-4 border-t border-[var(--stroke)] pt-4">
                  <button type="button" className="btn btn-sm" onClick={onConsole}>
                    Open the Integrity lab <ArrowRight size={13} />
                  </button>
                </div>
              </div>
            )}
          </Panel>
        </div>
      </Reveal>
    </Section>
  )
}

/* ── 5. Why it wins ────────────────────────────────────────────────────────── */
const PRINCIPLES = [
  { icon: <ShieldCheck size={17} />, title: 'Evidence before action', body: 'The agent does not get to call a fix proven because it sounds plausible. A simulated outcome or verified operator record must support the claim.' },
  { icon: <GitBranch size={17} />, title: 'Version-scoped knowledge', body: 'A remediation result is tied to the service, failure signature and software version where it was observed. Old success is stale evidence, not a universal rule.' },
  { icon: <CircleCheck size={17} />, title: 'Human control stays explicit', body: 'Relapse is decision support. It does not run shell commands, deploy changes, restart services or make production changes on its own.' },
  { icon: <Database size={17} />, title: 'Traceable operational memory', body: 'The decision trace shows what was recalled, which actions were excluded, why a choice was made and what outcome was observed.' },
]

function WhySection() {
  return (
    <Section
      id="why"
      eyebrow="Built for responsible operations"
      title={<>Useful memory needs <span className="gradient-text">boundaries.</span></>}
      lead="An incident-response agent should be able to explain the evidence behind a recommendation—and know when that evidence is not enough."
    >
      <div className="grid gap-4 md:grid-cols-2">
        {PRINCIPLES.map((item, index) => (
          <Reveal key={item.title} delay={index * 70}>
            <Panel className="h-full" bodyClassName="px-5 pb-5 pt-4" icon={item.icon} title={item.title}>
              <p className="text-[13px] leading-relaxed text-muted">{item.body}</p>
            </Panel>
          </Reveal>
        ))}
      </div>
    </Section>
  )
}

/* ── Footer / CTA ──────────────────────────────────────────────────────────── */
function Footer({ onConsole }: { onConsole: () => void }) {
  return (
    <footer style={{ paddingTop: 96, paddingBottom: 48 }}>
      <div className="wrap-wide">
        <Reveal>
          <div
            className="glass-2 noise relative overflow-hidden px-8 py-14 text-center"
            style={{ borderRadius: 26 }}
          >
            <div
              className="pointer-events-none absolute inset-0 opacity-70"
              style={{ background: 'radial-gradient(60% 120% at 50% 0%, color-mix(in oklab, var(--brand-2) 20%, transparent), transparent 70%)' }}
            />
            <div className="relative">
              <h2 className="balance mx-auto max-w-[24ch] text-[clamp(26px,3.6vw,42px)] font-semibold leading-tight">
                Give your on-call agent a memory it can’t unlearn.
              </h2>
              <p className="mx-auto mt-4 max-w-[56ch] text-[14px] leading-relaxed text-muted">
                Run the console, fire an incident, watch the reasoning trace, teach it a postmortem note, and ask it what it has
                learned. It all runs without a single API key.
              </p>
              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <button type="button" className="btn btn-primary" onClick={onConsole}>
                  <Play size={15} /> Open the live console
                </button>
                <a className="btn" href="https://hindsight.vectorize.io" target="_blank" rel="noreferrer">
                  Hindsight docs <ArrowRight size={14} />
                </a>
              </div>
              <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[11.5px] text-faint">
                <span>Relapse · built for the Hindsight hackathon</span>
                <span className="hidden sm:inline">·</span>
                <span className="num">promo MEMHACK1218</span>
                <span className="hidden sm:inline">·</span>
                <span>TypeScript · Fastify · React</span>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </footer>
  )
}
