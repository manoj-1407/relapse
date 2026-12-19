import { useState } from 'react'
import {
  AlertOctagon,
  ArrowRight,
  Cloud,
  CreditCard,
  DatabaseZap,
  HeartPulse,
  ShieldCheck,
  Brain,
  CircleCheck,
  Database,
  GitBranch,
  Layers,
  LibraryBig,
  MessageSquareQuote,
  Play,
  Repeat,
  Timer,
  Trophy,
  Wrench,
} from 'lucide-react'
import { api } from '../../lib/api'
import { useApp } from '../../lib/app-context'
import { useReveal } from '../../lib/hooks'
import type { ScenarioRun } from '../../lib/types'
import { ScenarioView } from '../console/ScenarioView'
import { Panel, Pill, Reveal } from '../ui/Primitives'

export function Sections({ onConsole }: { onConsole: () => void }) {
  return (
    <>
      <ProblemSection />
      <MemorySection />
      <HowSection />
      <UseCasesSection />
      <DemoSection onConsole={onConsole} />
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
          <div className="mx-auto max-w-[74ch] text-center">
            <div className="eyebrow">{eyebrow}</div>
            <h2 className="balance mt-3 text-[clamp(26px,3.4vw,40px)] font-semibold leading-tight">{title}</h2>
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

function DemoSkeleton() {
  return (
    <div className="grid gap-5">
      <div className="glass-2 p-5">
        <SkeletonLine w="32%" h={14} />
        <div className="mt-3"><SkeletonLine w="72%" h={11} /></div>
        <div className="mt-2"><SkeletonLine w="60%" h={11} /></div>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="glass p-5">
            <SkeletonLine w="40%" h={13} />
            <div className="mt-4"><SkeletonChart bars={16} height={120} /></div>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ── 5. Why it wins ────────────────────────────────────────────────────────── */
const CRITERIA = [
  {
    icon: <Trophy size={16} />,
    weight: '30%',
    label: 'Innovation',
    body: 'Most “agent” demos are stateless with extra steps. Ours has a longitudinal memory that changes its behaviour over time, plus a cross-service transfer mechanism that makes the whole fleet smarter from any single team’s bad night.',
  },
  {
    icon: <Brain size={16} />,
    weight: '25%',
    label: 'Use of Hindsight memory',
    body: 'All four primitives are load-bearing: createBank for disposition, retain with structured tags and metadata for every outcome, scoped recall before each decision, and reflect for the on-call journal. Remove Hindsight and the agent measurably degenerates to the baseline.',
  },
  {
    icon: <LibraryBig size={16} />,
    weight: '20%',
    label: 'Technical implementation',
    body: 'A typed TypeScript monorepo — Fastify API, SSE incident streaming, a dual-agent A/B harness, a deterministic offline fallback so the demo never dies on stage, and unit + smoke tests over the engine.',
  },
  {
    icon: <Wrench size={16} />,
    weight: '15%',
    label: 'User experience',
    body: 'This page. A dark/light operator console with live reasoning traces, a memory force-graph, side-by-side scenario comparison and skeleton-loaded streaming — the interface an on-call engineer would actually keep open.',
  },
  {
    icon: <Timer size={16} />,
    weight: '10%',
    label: 'Real-world impact',
    body: 'Incident response is one of the clearest places where institutional memory pays for itself. Fewer repeat mistakes and a shorter MTTR is directly measurable in the simulation — and directly recognisable to anyone who has carried a pager.',
  },
]

function WhySection() {
  return (
    <Section
      id="why"
      eyebrow="Why this matters"
      title="Built against the scorecard, not around it"
      lead="Every judging axis, and the concrete thing in the product that answers it."
    >
      <div className="grid gap-4 lg:grid-cols-2">
        {CRITERIA.map((c, i) => (
          <Reveal key={c.label} delay={i * 70}>
            <Panel
              className="h-full"
              bodyClassName="px-5 pb-5 pt-4"
              icon={c.icon}
              title={
                <span className="flex items-center gap-2">
                  <span className="text-[14px]">{c.label}</span>
                  <Pill tone="brand">{c.weight}</Pill>
                </span>
              }
            >
              <p className="text-[13px] leading-relaxed text-muted">{c.body}</p>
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
