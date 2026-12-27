import type { ReactNode } from 'react'
import {
  AlertTriangle,
  BrainCircuit,
  Check,
  Compass,
  FlaskConical,
  GitBranch,
  History,
  Layers3,
  Lock,
  Network,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Sparkles,
  Swords,
  TerminalSquare,
  Timer,
  X,
} from 'lucide-react'
import {
  Band,
  Callout,
  CardGrid,
  CtaBand,
  DataTable,
  FaqList,
  FeatureGrid,
  PageHero,
  Steps,
} from './blocks'
import { MarketingPage } from './chrome'
import { navigate } from '../lib/hooks'
import { Pill } from '../components/ui/Primitives'

/* ── Cell helpers ───────────────────────────────────────────────────────────── */

function Yes({ children = 'Yes' }: { children?: ReactNode }) {
  return (
    <span className="inline-flex items-start gap-1.5 text-[var(--ok)]">
      <Check size={14} className="mt-0.5 shrink-0" />
      <span className="text-muted">{children}</span>
    </span>
  )
}

function No({ children = 'No' }: { children?: ReactNode }) {
  return (
    <span className="inline-flex items-start gap-1.5 text-[var(--bad)]">
      <X size={14} className="mt-0.5 shrink-0" />
      <span className="text-muted">{children}</span>
    </span>
  )
}

function Partial({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-start gap-1.5 text-[var(--warn)]">
      <AlertTriangle size={14} className="mt-0.5 shrink-0" />
      <span className="text-muted">{children}</span>
    </span>
  )
}

/* ── /compare ───────────────────────────────────────────────────────────────── */

function ComparePage() {
  return (
    <MarketingPage
      title="Why version-aware memory wins"
      description="How version-aware, evidence-graded memory differs from a stateless agent, a generic vector-memory layer and a runbook wiki."
    >
      <PageHero
        eyebrow="Why Relapse"
        title={<>Memory that <span className="gradient-text">constrains</span>, not just recalls.</>}
        lead="On-call agents that merely retrieve more text still guess. Relapse turns memory into a policy: verified outcomes narrow the set of legal actions, unverified notes cannot, and the running version decides whether yesterday's fix still counts. Here is how that compares to the archetypes you already know."
        actions={[
          { label: 'Open the operator console', to: '/console', primary: true },
          { label: 'Read the evidence model', to: '/trust' },
        ]}
      />

      <Band
        eyebrow="Side by side"
        title="Four archetypes, one table"
        lead="We describe the categories, not brands — a given product may combine several of these behaviours."
      >
        <DataTable
          head={['Capability', 'Stateless agent', 'LLM + vector memory', 'Runbook / wiki automation', 'Relapse']}
          rows={[
            [
              'Remembers past incidents',
              <No key="1">Each run starts cold</No>,
              <Yes key="2">Retrieves similar text</Yes>,
              <Partial key="3">Human-written docs only</Partial>,
              <Yes key="4">Verified outcomes in an exact ledger</Yes>,
            ],
            [
              'Version is part of the evidence',
              <No key="1" />,
              <No key="2">Text has no version hinge</No>,
              <Partial key="3">If a human keeps it current</Partial>,
              <Yes key="4">Every row is stamped with the service version</Yes>,
            ],
            [
              'Memory changes the action space',
              <No key="1" />,
              <No key="2">Adds context; the model still guesses</No>,
              <Partial key="3">Suggests a procedure</Partial>,
              <Yes key="4">Banned / proven / stale sets constrain the model</Yes>,
            ],
            [
              'Can an unverified note ban a fix?',
              <No key="1" />,
              <Yes key="2">Poisoned text can mislead</Yes>,
              <Partial key="3">A stale doc can</Partial>,
              <Yes key="4">No — bans come only from verified outcomes</Yes>,
            ],
            [
              'Cost of a known fix',
              <No key="1">Always re-reasons</No>,
              <No key="2">Always re-embeds and re-prompts</No>,
              <Partial key="3">Human reads and acts</Partial>,
              <Yes key="4">A proven fix reuses directly — no model call</Yes>,
            ],
            [
              'Knowledge transfers across services',
              <No key="1" />,
              <Partial key="2">Only by semantic similarity</Partial>,
              <No key="3" />,
              <Yes key="4">Matches on signature + version with lower confidence</Yes>,
            ],
            [
              'Escalates when evidence runs out',
              <Partial key="1">Only if coded to</Partial>,
              <No key="2">Tends to answer anyway</No>,
              <Partial key="3">Depends on the operator</Partial>,
              <Yes key="4">Explicit escalation with a human approval queue</Yes>,
            ],
            [
              'Auditable decision trail',
              <No key="1" />,
              <Partial key="2">Prompt logs at best</Partial>,
              <Partial key="3">Ticket history</Partial>,
              <Yes key="4">Evidence class, source and outcome retained per decision</Yes>,
            ],
          ]}
        />
      </Band>

      <Band
        eyebrow="The difference, in four moves"
        title={<>The part the other archetypes <span className="gradient-text">cannot do</span>.</>}
      >
        <FeatureGrid
          items={[
            {
              icon: <Timer size={16} />,
              title: 'Version is the hinge',
              body: 'A fix that worked on v1 is stale evidence on v2. The system will not silently carry authority across a deploy — the most common way operational memory rots.',
            },
            {
              icon: <Swords size={16} />,
              title: 'Evidence is graded, not blended',
              body: 'Verified outcomes outrank observations, which outrank assertions. A direct attack — poisoning the memory with false notes — cannot turn a working fix into a banned one.',
            },
            {
              icon: <RefreshCw size={16} />,
              title: 'Proven memory bypasses inference',
              body: 'When a verified fix already answers the question, no model call is made. Memory is not just context; it is a shortcut with a paper trail.',
            },
            {
              icon: <GitBranch size={16} />,
              title: 'Knowledge transfers, with a discount',
              body: 'A fix proven by another service for the same signature and version transfers in — tagged with lower confidence than a first-hand verified outcome.',
            },
          ]}
        />
      </Band>

      <Band eyebrow="How we stay honest" title="What we do not claim">
        <div className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
          <Callout tone="info" title="Comparisons describe behaviour, not marketing">
            This table contrasts <em>approaches</em>. A specific vendor may build version-aware, evidence-graded memory tomorrow — and that would be the right call. Relapse's claim is about a design choice made on purpose, and provable in this repository.
          </Callout>
          <Callout tone="warn" title="A demonstration build">
            Relapse runs against controlled simulations and an optional Hindsight memory backend. It does not touch live infrastructure today. Every quantitative claim elsewhere on this site is reproducible from a clean clone.
          </Callout>
        </div>
      </Band>

      <Band eyebrow="Frequently asked" title="The questions judges actually ask">
        <FaqList
          items={[
            { q: 'Is this not just RAG over past incidents?', a: 'Retrieval adds text to a prompt. Relapse classifies each recalled row by evidence class and version, then removes banned actions from the model’s allowed set. The model is choosing from a smaller, safer menu — not a longer context window.' },
            { q: 'Why not let the model decide what is trustworthy?', a: 'Because a poisoned note will convince it. Trust is a policy decision, so it lives in code: verified outcomes outrank observations outrank assertions, and only verified outcomes can ban or promote an action.' },
            { q: 'What happens on a new version?', a: 'Old successes become stale, not proven. They are still shown as history, but they no longer authorise a fix, and any contested belief is flagged for re-verification instead of being quietly trusted.' },
            { q: 'How does this save money?', a: 'A verified fix for the current signature and version is reused with no model call at all. Memory is a decision cache with an evidence trail, not just a bigger prompt.' },
            { q: 'Could a competitor copy this?', a: 'The ideas are not secret — that is the point. The wedge is that the pieces only work together: the ledger, the evidence order, the version hinge and the guard contract. We would rather be judged on the working system than on a slide.' },
          ]}
        />
      </Band>

      <CtaBand
        title="See the difference on one timeline"
        body="Run a real scripted incident through a stateless agent and a memory-backed one, side by side, in the browser."
        primary={{ label: 'Open the operator console', to: '/console' }}
        secondary={{ label: 'Read the benchmark', to: '/benchmark' }}
      />
    </MarketingPage>
  )
}

/* ── /roadmap ───────────────────────────────────────────────────────────────── */

const ROADMAP: {
  lane: string
  tone: 'ok' | 'brand' | 'muted'
  icon: ReactNode
  blurb: string
  items: { title: string; body: string; tags?: string[] }[]
}[] = [
  {
    lane: 'Shipped',
    tone: 'ok',
    icon: <Check size={16} />,
    blurb: 'Working today in this repository, with tests.',
    items: [
      { title: 'Agent Guard contract', body: 'A single decision endpoint returning allow / block / stale / escalate, with an evidence class attached to every verdict.', tags: ['guard', 'api'] },
      { title: 'Version-aware ledger', body: 'Exact outcome rows stamped with service version, with staleness and contradiction detection.', tags: ['memory'] },
      { title: 'Integrity lab', body: 'A live red-team that poisons memory and shows the defence refusing the attack.', tags: ['trust'] },
      { title: 'Policy as code + approvals', body: 'A policy file that can only make a verdict stricter, plus a human approval queue for risky actions.', tags: ['policy'] },
      { title: 'RepeatBench + weekly digest', body: 'An open repeated-failure benchmark and a service reliability scorecard built from real counters.', tags: ['benchmark'] },
    ],
  },
  {
    lane: 'In progress',
    tone: 'brand',
    icon: <FlaskConical size={16} />,
    blurb: 'Built and wired, but blocked on a key or a live credential.',
    items: [
      { title: 'Coding agent, live model run', body: 'The guarded loop works offline against fixtures; a live LLM run needs a model key before it can be recorded as evidence.', tags: ['blocked: LLM_API_KEY'] },
      { title: 'Slack and GitHub adapters', body: 'A Slack slash command and a signed GitHub webhook so the guard runs where on-call already lives.', tags: ['adapters'] },
      { title: 'PostgreSQL persistence', body: 'The schema and migration exist; a provisioned database turns the in-process ledger into a durable, multi-tenant store.', tags: ['storage'] },
    ],
  },
  {
    lane: 'Planned',
    tone: 'muted',
    icon: <Compass size={16} />,
    blurb: 'Direction, not commitments.',
    items: [
      { title: 'Live observability ingest', body: 'Read-only connectors for alerting and metrics so real incidents, not simulations, feed the ledger.', tags: ['integrations'] },
      { title: 'Team memory and roles', body: 'Multi-operator identity, review workflows and per-team memory banks with isolation.', tags: ['multi-tenant'] },
      { title: 'Guarded remediation', body: 'Opt-in execution of a proven fix through a narrow, sandboxed interface — only after human approval.', tags: ['safety'] },
      { title: 'Public benchmark leaderboard', body: 'An open, reproducible leaderboard so any memory strategy can be measured on equal terms.', tags: ['open'] },
    ],
  },
]

function RoadmapPage() {
  return (
    <MarketingPage
      title="Roadmap"
      description="What is shipped, what is blocked, and what is planned for the Relapse incident-memory agent."
    >
      <PageHero
        eyebrow="Roadmap"
        title={<>What is <span className="gradient-text">real</span>, what is next.</>}
        lead="We separate what works today from what is blocked and what is aspirational. Nothing here is dated, because a demonstration build should not promise a calendar — it should be honest about state."
        actions={[
          { label: 'See what is shipped', to: '/product' },
          { label: 'Read the changelog', to: '/changelog' },
        ]}
      />

      <Band eyebrow="Three lanes" title="State, not theatre">
        <div className="grid gap-5 lg:grid-cols-3">
          {ROADMAP.map((lane) => (
            <div key={lane.lane} className="glass flex flex-col rounded-2xl p-5">
              <div className="flex items-center justify-between">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-[var(--brand-bg)] text-[var(--brand-2)]">{lane.icon}</span>
                <Pill tone={lane.tone}>{lane.lane}</Pill>
              </div>
              <p className="mt-4 text-[12.5px] leading-relaxed text-muted">{lane.blurb}</p>
              <div className="mt-5 space-y-3">
                {lane.items.map((item) => (
                  <div key={item.title} className="rounded-xl border border-[var(--stroke)] bg-[var(--panel)] p-4">
                    <b className="text-[13px]">{item.title}</b>
                    <p className="mt-1.5 text-[12px] leading-relaxed text-muted">{item.body}</p>
                    {item.tags && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {item.tags.map((t) => (
                          <span key={t} className="rounded-full border border-[var(--stroke)] bg-[var(--panel-2)] px-2 py-0.5 text-[10px] text-dim">
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Band>

      <Band
        eyebrow="How we work"
        title="A task is only done when it is provable"
        lead="Every item above moves through the same gate — the habit that keeps the shipped lane honest."
      >
        <Steps
          items={[
            { n: '01', icon: <TerminalSquare size={16} />, title: 'Build it for real', body: 'No mock-only paths. If it claims a behaviour, it must be exercised by a test or a scripted run.' },
            { n: '02', icon: <ShieldCheck size={16} />, title: 'Prove it in a gate', body: 'Typecheck, unit tests, the HTTP smoke suite and an end-to-end browser run must all pass before anything is pushed.' },
            { n: '03', icon: <History size={16} />, title: 'Record the evidence', body: 'Benchmarks and demo runs are committed as files, labelled offline or live, so the claim can be re-derived.' },
            { n: '04', icon: <Lock size={16} />, title: 'Refuse to fake it', body: 'If a step needs a key or credential we do not have, we mark it blocked instead of inventing a result.' },
          ]}
        />
      </Band>

      <Band eyebrow="Design principles" title="The constraints we will not trade away">
        <div className="grid gap-4 lg:grid-cols-2">
          <Callout tone="ok" title="Determinism before intelligence">
            Policy checks run in code over exact ledger rows. The model proposes; the guard disposes. Two runs of the same evidence give the same verdict.
          </Callout>
          <Callout tone="info" title="Memory must be cheap to trust">
            A human should be able to read one row and see service, version, action, outcome, provenance and why it was trusted. No hidden scoring.
          </Callout>
          <Callout tone="brand" title="Escalation is a feature">
            A confident wrong answer is worse than an honest hand-off. Running out of evidence is a valid, first-class outcome.
          </Callout>
          <Callout tone="warn" title="Safety over autonomy">
            Relapse does not execute remediation. It constrains what an agent may do and hands the risky calls to a human.
          </Callout>
        </div>
      </Band>

      <Band eyebrow="Also worth a look" title="Deeper into the system">
        <CardGrid
          items={[
            { icon: <Layers3 size={18} />, title: 'Architecture', body: 'The memory-to-policy loop, the evidence model and the deployment topology in one place.', tags: ['diagrams'] },
            { icon: <Network size={18} />, title: 'Integrations', body: 'What runs today, and the Slack and GitHub adapters still on the roadmap.', tags: ['adapters'] },
            { icon: <Rocket size={18} />, title: 'Benchmark', body: 'RepeatBench: reproduced from a clean clone, no hidden harness.', tags: ['open'] },
          ]}
        />
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-primary" onClick={() => navigate('/compare')}>
            <Sparkles size={14} /> Why Relapse vs alternatives
          </button>
          <button type="button" className="btn" onClick={() => navigate('/console')}>
            <BrainCircuit size={14} /> Open the console
          </button>
        </div>
      </Band>

      <CtaBand
        title="Read the source, not the promise"
        body="Every claim on this page maps to code, a test or a committed evidence file. Start with the repository."
        primary={{ label: 'Open the operator console', to: '/console' }}
        secondary={{ label: 'Documentation', to: '/docs' }}
      />
    </MarketingPage>
  )
}

export { ComparePage, RoadmapPage }
