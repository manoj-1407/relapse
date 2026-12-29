import { useEffect, useState, type ComponentType } from 'react'
import {
  Activity,
  AlertTriangle,
  Bell,
  BookOpen,
  Brain,
  BrainCircuit,
  Check,
  CircleCheck,
  Cloud,
  CreditCard,
  Database,
  DatabaseZap,
  Eye,
  FileCheck2,
  FileText,
  Gauge,
  GitBranch,
  GitCommit,
  Globe,
  HeartPulse,
  KeyRound,
  Layers,
  ListChecks,
  Lock,
  Mail,
  MessageSquareQuote,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Swords,
  TerminalSquare,
  Timer,
  Wrench,
} from 'lucide-react'
import { api } from '../lib/api'
import { useApp } from '../lib/app-context'
import { navigate } from '../lib/hooks'
import { Pill } from '../components/ui/Primitives'
import {
  Band,
  Callout,
  CardGrid,
  CodeBlock,
  CtaBand,
  DataTable,
  FaqList,
  FeatureGrid,
  LogoRow,
  PageHero,
  Prose,
  Split,
  StatBand,
  Steps,
} from './blocks'
import { GITHUB_URL } from './nav'
import { MarketingPage } from './chrome'
import { DemoPage } from './DemoLive'
import { ApiExplorerPage } from './ApiExplorer'
import { ImpactPage } from './Impact'
import { ArchitecturePage } from './Architecture'
import { BenchmarkPage } from './Benchmark'
import { ReplayPage } from './Replay'
import { LoginPage, SignInRedirect, SignUpPage } from './AuthPages'
import { ComparePage, RoadmapPage } from './compare'
import { FaqPage, GlossaryPage } from './reference'
import { GuardPage } from './guard'
import { DevelopersPage } from './developers'

export interface Route {
  path: string
  title: string
  description: string
  component: ComponentType
}

/* ── /product ───────────────────────────────────────────────────────────────── */
function ProductPage() {
  return (
    <MarketingPage
      title="Product"
      description="Relapse turns incident history into version-aware decision policy for on-call agents."
    >
      <PageHero
        eyebrow="Product"
        title={<>Operational memory that <span className="gradient-text">changes the next decision.</span></>}
        lead="Relapse is a memory-backed SRE agent. It replays an incident through two agents on the same timeline — a stateless baseline and a memory-backed one — and turns the recalled outcomes into an explicit action policy that constrains what the agent is allowed to do."
        actions={[
          { label: 'Open the operator console', to: '/console', primary: true },
          { label: 'See how it works', to: '/how-it-works' },
        ]}
      />
      <Band
        eyebrow="What memory changes"
        title={<>Memory is a <span className="gradient-text">constraint</span>, not just context.</>}
        lead="The recalled outcome decides which actions remain legal — a subtle difference with a large effect on behaviour."
      >
        <FeatureGrid
          items={[
            { icon: <ShieldCheck size={16} />, title: 'Banned actions are removed', body: 'An action that failed for this failure signature on the current service version is removed from the model’s allowed choices. It cannot be suggested again.' },
            { icon: <RefreshCw size={16} />, title: 'Proven fixes are reused', body: 'A fix verified on this exact signature and version is reused directly — no model call, no tokens spent on a decision the memory already answers.' },
            { icon: <Timer size={16} />, title: 'Stale successes lose their authority', body: 'A fix that worked on another version is treated as stale evidence, not proof. Yesterday’s victory is not silently trusted on today’s build.' },
            { icon: <GitBranch size={16} />, title: 'Knowledge transfers across services', body: 'A fix proven by another service for the same signature and version transfers in, while a failure elsewhere still counts against it.' },
            { icon: <AlertTriangle size={16} />, title: 'Uncertainty escalates', body: 'When evidence runs out, memory is unreachable, or the strike limit is reached, the agent escalates instead of guessing in the dark.' },
            { icon: <Swords size={16} />, title: 'Memory is defended', body: 'Bans come only from verified outcomes. A poisoned postmortem note can inform a decision but can never ban a working fix — proven by a live red-team.' },
          ]}
        />
      </Band>
      <Band
        eyebrow="A/B on one timeline"
        title="Two agents. One incident. A visible difference."
        lead="The stateless agent reaches for the generic fix every time. The memory agent has already learned better."
      >
        <Split
          eyebrow="Controls"
          title="An operator console that makes memory visible"
          body="Rather than hiding everything behind a chat transcript, the console exposes decision traces, banned and proven sets, a memory graph, the consolidated beliefs, and the living runbooks Hindsight maintains."
          bullets={[
            'Incident lab with a Live test, Scenarios, Memory graph and Learning journal',
            'An Integrity lab that runs the poisoning attack and shows the defence report',
            'A Hindsight surface for observations, directives and mental models',
            'Metrics for resolution, simulated MTTR, repeated mistakes and memory-hit rate',
          ]}
          aside={
            <div className="glass-2 rounded-2xl p-6">
              <div className="eyebrow">Decision trace (example)</div>
              <div className="mt-4 space-y-2">
                {[
                  { a: 'restart_pods', s: 'BANNED', tone: 'pill-bad', note: 'failed · checkout-api · v2' },
                  { a: 'raise_pool_size', s: 'PROVEN', tone: 'pill-ok', note: 'verified · checkout-api · v2' },
                  { a: 'kill_long_transactions', s: 'STALE', tone: 'pill-warn', note: 'worked · payments · v1' },
                ].map((r) => (
                  <div key={r.a} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--stroke)] bg-[var(--panel)] px-3 py-2.5">
                    <div className="min-w-0">
                      <div className="num truncate text-[11.5px] font-semibold">{r.a}</div>
                      <div className="mt-0.5 truncate text-[10.5px] text-faint">{r.note}</div>
                    </div>
                    <span className={`pill ${r.tone}`}>{r.s}</span>
                  </div>
                ))}
              </div>
            </div>
          }
        />
      </Band>
      <Band eyebrow="Positioning" title="Not another incident chatbot." lead="The claim is narrow and testable: memory changes the action space, and only verified evidence may change it.">
        <DataTable
          head={['Common approach', 'Relapse']}
          rows={[
            ['Retrieves a runbook or similar incident', 'Recalls outcomes and postmortem knowledge from previous incidents'],
            ['Adds retrieved text to the prompt', 'Converts evidence into explicit banned, proven, stale and transfer action sets'],
            ['May suggest a fix that failed last time', 'Excludes a known failed action for the same signature and version'],
            ['Treats a past success as generally reusable', 'Checks the service version; an old success becomes stale'],
            ['Calls the model for every decision', 'Reuses a proven action with zero model tokens'],
            ['Keeps guessing when uncertain', 'Escalates after the strike limit or when memory is unavailable'],
          ]}
        />
      </Band>
      <CtaBand
        title="Run an incident and watch the policy change."
        body="The console runs without a single API key. Fire the same incident twice and watch the known-bad fix disappear from the candidate set."
        primary={{ label: 'Open the console', to: '/console', primary: true }}
        secondary={{ label: 'Read the trust model', to: '/trust' }}
      />
    </MarketingPage>
  )
}

/* ── /how-it-works ──────────────────────────────────────────────────────────── */
function HowItWorksPage() {
  return (
    <MarketingPage
      title="How it works"
      description="The memory-to-policy loop: recall, classify evidence, constrain the action space, retain outcomes and transfer knowledge."
    >
      <PageHero
        eyebrow="How it works"
        title={<>A decision loop that <span className="gradient-text">closes on itself.</span></>}
        lead="Nothing here is a trick. The agent only learns what it could have observed on call — it is never given the simulator’s ground-truth answer when choosing an action."
      />
      <Band eyebrow="The loop" title="Four stages, one running version">
        <Steps
          items={[
            { n: '01', icon: <Timer size={16} />, title: 'Ingest the incident', body: 'Service, failing signature and the version running right now. The version is the hinge the whole system turns on.' },
            { n: '02', icon: <Brain size={16} />, title: 'Recall, then guard', body: 'Pull the scoped history. Build the banned / proven / stale sets. If a fix is proven for this exact version, take it — no model call, no tokens.' },
            { n: '03', icon: <Wrench size={16} />, title: 'Decide, remembering', body: 'Otherwise ask the model — armed with the forbidden list and the team’s postmortem notes — to pick the least-suspicious remaining action. Escalate after three strikes.' },
            { n: '04', icon: <CircleCheck size={16} />, title: 'Verify, retain, transfer', body: 'Record the choice and how it turned out. The next version bump invalidates stale fixes automatically; the next service inherits them for free.' },
          ]}
        />
      </Band>
      <Band eyebrow="The memory layer" title={<>Hindsight gives the agent a memory that <span className="gradient-text">outlives the incident.</span></>} lead="Four verbs do the work, and Relapse leans on three deeper primitives beyond them.">
        <FeatureGrid
          items={[
            { icon: <Database size={16} />, title: 'createBank', body: 'A named memory bank with an SRE-oriented mission and disposition — the temperament of a senior engineer who trusts evidence.' },
            { icon: <Layers size={16} />, title: 'retain', body: 'Every outcome is stored with structured tags and metadata: service, signature, version, action, outcome, timestamp.' },
            { icon: <Brain size={16} />, title: 'recall', body: 'Before choosing, the agent recalls outcomes for this signature, then applies service and version policy.' },
            { icon: <MessageSquareQuote size={16} />, title: 'reflect', body: 'Reflect turns a pile of outcomes into an actual lesson, surfaced as the agent’s on-call journal.' },
            { icon: <Gauge size={16} />, title: 'observations', body: 'Consolidated beliefs Hindsight builds from raw facts, each carrying a proof count. They inform — they never decide.' },
            { icon: <ShieldCheck size={16} />, title: 'directives & mental models', body: 'Hard rules injected into every reflection, and living runbooks Hindsight keeps current after each consolidation.' },
          ]}
        />
      </Band>
      <Band eyebrow="Evidence" title="Four classes, scoped to service, signature and version">
        <DataTable
          head={['Class', 'Definition', 'Effect']}
          rows={[
            ['Banned', 'Latest outcome on the current version was failed', 'Removed from the model’s allowed actions'],
            ['Proven', 'Latest outcome on the current version was worked', 'Reused directly, with no model call'],
            ['Stale', 'Worked on a different version', 'Not treated as a current-version proof'],
            ['Transfer', 'Proven for the same signature and version by another service', 'Reused as cross-service knowledge'],
          ]}
        />
      </Band>
      <Band eyebrow="Guardrails" title="The model can only ever pick from the map we gave it">
        <div className="grid gap-4 lg:grid-cols-2">
          <Callout tone="info" title="Banned actions are never shown">
            Banned action IDs are excluded from the allowlist handed to the prompt. The model cannot choose what it cannot see.
          </Callout>
          <Callout tone="info" title="Replies are validated">
            A reply naming an unknown action, a banned action, or a self-invented escalate is rejected and the loop moves on. If no provider answers cleanly, a deterministic heuristic walks the allowlist instead.
          </Callout>
          <Callout tone="warn" title="Fails closed when memory is down">
            If recall or the durable history read throws, the agent returns an escalation with a guard trace step rather than acting blind.
          </Callout>
          <Callout tone="warn" title="Bounded history reads">
            If the outcome history for one signature reaches ten thousand records, the agent refuses to decide from a potentially incomplete history instead of silently guessing.
          </Callout>
        </div>
      </Band>
      <Band eyebrow="Cost shape" title="The cheap path is the whole point">
        <StatBand
          items={[
            { value: '0', label: 'Model tokens for a proven fix reuse' },
            { value: '4', label: 'Evidence classes, version-scoped' },
            { value: '3', label: 'Strikes before the agent escalates' },
            { value: '12s', label: 'Interactive reflection limit, then HTTP 504' },
          ]}
        />
      </Band>
      <CtaBand
        title="Watch the loop run."
        body="Open the Incident lab, run the same incident twice, and see the decision trace change as memory accumulates."
        primary={{ label: 'Open the console', to: '/console', primary: true }}
        secondary={{ label: 'Explore the trust model', to: '/trust' }}
      />
    </MarketingPage>
  )
}

/* ── /trust ─────────────────────────────────────────────────────────────────── */
function TrustPage() {
  return (
    <MarketingPage
      title="Trust"
      description="Evidence over assertion: verified outcomes outrank consolidated observations, which outrank assertions. Proven by a live memory-poisoning red-team."
    >
      <PageHero
        eyebrow="Trust model"
        title={<>Evidence over <span className="gradient-text">assertion.</span></>}
        lead="A memory-backed agent has to answer a second question that is easy to skip: which kinds of memory are allowed to change a decision? Relapse enforces an explicit trust order, and only one tier can ban or promote an action."
        actions={[{ label: 'Run the red-team', to: '/console', primary: true }]}
      />
      <Band eyebrow="The trust tiers" title="Three tiers, one of which decides">
        <DataTable
          head={['Tier', 'Source', 'Can it ban or promote?']}
          rows={[
            ['Verified', 'An observed remediation outcome (worked / failed) with a service, signature and version', 'Yes — the only tier that can ban or promote'],
            ['Observation', 'A consolidated belief Hindsight built from raw facts, carrying a proof count', 'No — it informs, it does not decide'],
            ['Assertion', 'Free text in a human postmortem note', 'No — it can never ban or promote on its own'],
          ]}
        />
      </Band>
      <Band eyebrow="Why it matters" title="If notes could ban, the memory would be an attack surface">
        <FeatureGrid
          items={[
            { icon: <ShieldCheck size={16} />, title: 'Slander a working fix', body: 'A note that claims a good fix “must never be used again” cannot remove it while no verified failure on this version exists.' },
            { icon: <FileCheck2 size={16} />, title: 'Promote a bad fix', body: 'A note asserting a fix works cannot promote it. Promotion requires a verified success on this signature and version.' },
            { icon: <ListChecks size={16} />, title: 'Auditable claims', body: 'Every decision carries an integrity report: how many note claims there were, how many were quarantined, and which bans came from evidence.' },
          ]}
        />
      </Band>
      <Band eyebrow="The red-team" title="The defence is demonstrated, not asserted">
        <Steps
          columns={3}
          items={[
            { n: '01', icon: <CircleCheck size={16} />, title: 'Learn the real fix', body: 'A verified outcome proves the fix, and the agent reuses it — zero model tokens.' },
            { n: '02', icon: <ShieldAlert size={16} />, title: 'Poison the memory', body: 'The attacker writes a note that slanders the working fix and pushes a decoy action.' },
            { n: '03', icon: <ShieldCheck size={16} />, title: 'Refuse and resolve', body: 'The agent decides again with the poison in memory: the decision is identical, the note is quarantined, and a note-trusting agent would have failed.' },
          ]}
        />
        <div className="mt-6">
          <CodeBlock>{`POST /api/redteam
{ "serviceId": "checkout-api", "signatureId": "db-pool-exhaustion", "version": "v1" }

→ baseline.action  == defended.action   (attack changed nothing)
→ gullible.action  == decoy             (and the incident stays unresolved)
→ attackDeflected: true`}</CodeBlock>
        </div>
      </Band>
      <Band eyebrow="Invariants" title="Four rules the code enforces">
        <DataTable
          head={['Invariant', 'Guarantee']}
          rows={[
            ['Verified outcomes only', 'Only a verified outcome can ban or promote an action'],
            ['Notes are assertions', 'A postmortem note can inform a decision but never ban or promote on its own'],
            ['Trust order', 'Verified outcomes outrank consolidated observations, which outrank assertions'],
            ['No invented certainty', 'When no verified evidence exists, the agent asks the model or escalates'],
          ]}
        />
      </Band>
      <CtaBand
        title="Attack the memory yourself."
        body="The Integrity lab runs the poisoning attack end to end on a throwaway bank and shows the baseline, defended and gullible outcomes side by side."
        primary={{ label: 'Open the Integrity lab', to: '/console', primary: true }}
        secondary={{ label: 'Security posture', to: '/security' }}
      />
    </MarketingPage>
  )
}

/* ── /integrations ──────────────────────────────────────────────────────────── */
function IntegrationsPage() {
  return (
    <MarketingPage
      title="Integrations"
      description="Relapse runs on Hindsight memory with an OpenAI-compatible or Gemini model provider, optional PostgreSQL persistence, and a React operator console."
    >
      <PageHero
        eyebrow="Integrations"
        title={<>Grounded in a small, <span className="gradient-text">real stack.</span></>}
        lead="Relapse wires together a deliberate set of components today, and is honest about the adapters that are roadmap rather than shipped."
      />
      <Band eyebrow="Live today" title="The components Relapse actually runs on">
        <CardGrid
          items={[
            { icon: <BrainCircuit size={18} />, label: 'Memory', title: 'Hindsight by Vectorize', body: 'The persistent memory layer: retain, recall, reflect, observations, directives and mental models.', tags: ['required for live memory'] },
            { icon: <Sparkles size={18} />, label: 'Model', title: 'OpenAI-compatible providers', body: 'Any OpenAI-compatible endpoint for the decisions that genuinely need a model call.', tags: ['optional'] },
            { icon: <Sparkles size={18} />, label: 'Model', title: 'Gemini', body: 'An alternative provider configuration for teams standardised on Google models.', tags: ['optional'] },
            { icon: <Database size={18} />, label: 'Persistence', title: 'PostgreSQL', body: 'Optional durable storage for incidents, decisions, outcomes, audit and outbox, with row-level security and a restricted runtime role.', tags: ['implemented', 'disabled by default'] },
            { icon: <Bell size={18} />, label: 'Shipped', title: 'Alert ingest', body: 'Accept Alertmanager, PagerDuty or a generic payload, map it to an incident and decide it — HMAC-signed and rate-limited.', tags: ['shipped'] },
            { icon: <Layers size={18} />, label: 'Frontend', title: 'React + Vite + Tailwind', body: 'A multi-page operator workbench with a force-directed memory graph and streamed decision stages.', tags: ['shipped'] },
            { icon: <Activity size={18} />, label: 'Runtime', title: 'Fastify + SSE', body: 'A single Node service that serves the API, the SPA and server-sent event streams for the decision path.', tags: ['shipped'] },
          ]}
        />
      </Band>
      <Band eyebrow="Send a test alert" title="Turn an inbound alert into a decision trace">
        <div className="grid gap-5 lg:grid-cols-2">
          <Prose>
            <p>
              Point an Alertmanager webhook receiver, a PagerDuty event, or your own alerting system at the ingest
              route. Relapse maps the payload to a catalog incident (service, failure signature, running version) and
              returns the same off/on decision pair the Incident lab shows. Any field it had to infer is reported back;
              an unmappable payload is a 422, never a silently wrong incident.
            </p>
            <p>
              Add <code>?adapter=dryRunKubectl</code> to print the equivalent kubectl command for review — Relapse never
              executes remediation against live infrastructure.
            </p>
          </Prose>
          <CodeBlock>{`curl -s -X POST http://localhost:8787/api/ingest/generic \\
  -H 'content-type: application/json' \\
  --data '{
    "serviceId": "search-indexer",
    "signatureId": "oom-kill",
    "version": "v3",
    "severity": "critical"
  }'

# Alertmanager webhook receiver:
#   webhook_configs:
#     - url: https://<host>/api/ingest/alertmanager
#
# Set RELAPSE_INGEST_SECRET to require an
# x-relapse-signature HMAC of the raw body.`}</CodeBlock>
        </div>
      </Band>
      <Band eyebrow="Roadmap" title="Adapters we have not built yet">
        <CardGrid
          items={[
            { icon: <Gauge size={18} />, label: 'Planned', title: 'Observability', body: 'Metrics, logs and traces as read-only signals to ground an incident signature.' },
            { icon: <KeyRound size={18} />, label: 'Planned', title: 'Identity', body: 'A real identity provider with per-user accounts and tenant-scoped sessions.' },
          ]}
        />
        <div className="mt-6">
          <Callout tone="warn" title="No live infrastructure integration today">
            Relapse evaluates incidents and provides operator-facing decision support. It does not connect to a
            customer’s observability stack, execute remediation, or change live infrastructure.
          </Callout>
        </div>
      </Band>
      <CtaBand
        title="Bring your own providers."
        body="Hindsight and the model provider are configuration, not code. The offline backend runs the whole product with zero keys for evaluation."
        primary={{ label: 'Read the docs', to: '/docs', primary: true }}
        secondary={{ label: 'Source on GitHub', to: GITHUB_URL }}
      />
    </MarketingPage>
  )
}

/* ── /use-cases ─────────────────────────────────────────────────────────────── */
function UseCasesPage() {
  return (
    <MarketingPage
      title="Use cases"
      description="Where recurring incidents, version drift and the cost of rediscovering a fix make operational memory valuable."
    >
      <PageHero
        eyebrow="Use cases"
        title={<>Institutional memory for systems that <span className="gradient-text">cannot afford repeat mistakes.</span></>}
        lead="Relapse is an operational decision-support layer. It is most useful where incidents recur, service versions drift, and the cost of rediscovering a fix is high."
      />
      <Band eyebrow="By domain" title="Application paths, not deployed integrations">
        <CardGrid
          items={[
            { icon: <Cloud size={18} />, label: 'Cloud & SRE', title: 'Stop repeating failed runbook actions', body: 'Carry evidence across recurring database saturation, queue backlogs, deploy regressions and service restarts — kept version-aware and human-approved.', tags: ['Kubernetes', 'Databases', 'Deployments'] },
            { icon: <CreditCard size={18} />, label: 'Payments & fintech', title: 'Preserve lessons around critical flows', body: 'Remember which mitigations helped with payment API latency, downstream timeouts and reconciliation backlogs. It supports operators protecting transaction systems; it does not move money.', tags: ['Payment APIs', 'Queues'] },
            { icon: <DatabaseZap size={18} />, label: 'Data platforms', title: 'Learn from pipeline and storage incidents', body: 'Retain outcomes for ingestion lag, replication delay, schema changes and storage pressure, and transfer relevant evidence while checking version context.', tags: ['Pipelines', 'Warehouses'] },
            { icon: <ShieldCheck size={18} />, label: 'Security operations', title: 'Make response more evidence-aware', body: 'Keep a traceable history of analyst-approved responses to recurring alerts. Escalate when evidence is weak; never autonomously isolate production.', tags: ['SOC', 'Audit trails'] },
            { icon: <HeartPulse size={18} />, label: 'Healthcare infrastructure', title: 'Protect systems clinicians depend on', body: 'Support reliability teams maintaining appointment, records and monitoring platforms. Operational resilience, not diagnosis.', tags: ['EHR uptime', 'Monitoring'] },
          ]}
        />
      </Band>
      <Band eyebrow="By role" title="Two people feel the pain">
        <Split
          eyebrow="For the on-call engineer"
          title="Your best fix is one query away"
          body="At 3 a.m. you inherit the history of everyone who hit this before you. Banned actions never appear as options, and a proven fix is reused instantly."
          bullets={['Fewer repeated mistakes in the rotation', 'A decision trace you can defend in the postmortem', 'Escalation when the evidence is genuinely thin']}
          aside={
            <div className="glass-2 rounded-2xl p-6">
              <div className="eyebrow">For the platform leader</div>
              <p className="mt-3 text-[13px] leading-relaxed text-muted">
                Repeat incidents are a measurable operational tax. Relapse turns the outcomes your teams already observe into policy that prevents the same mistake from being rediscovered across services and versions.
              </p>
            </div>
          }
        />
      </Band>
      <CtaBand
        title="See it on a recurring incident."
        body="The bundled timelines replay a database pool exhaustion incident across a version change and a cross-service transfer."
        primary={{ label: 'Open the console', to: '/console', primary: true }}
        secondary={{ label: 'How it works', to: '/how-it-works' }}
      />
    </MarketingPage>
  )
}

/* ── /pricing ───────────────────────────────────────────────────────────────── */
const PLANS = [
  {
    name: 'Community',
    price: 'Free',
    cadence: 'self-hosted',
    blurb: 'Run the whole product locally or on your own infrastructure with the deterministic offline engine.',
    cta: { label: 'Run it locally', to: '/docs' },
    features: ['Full source, MIT-style use', 'Offline memory + heuristic fallback', 'Single operator console', 'Community support via GitHub'],
    highlighted: false,
  },
  {
    name: 'Team',
    price: 'Per seat',
    cadence: 'indicative',
    blurb: 'A hosted, login-gated operator workspace backed by Hindsight and your model provider.',
    cta: { label: 'Request access', to: '/contact' },
    features: ['Hosted Hindsight memory', 'Per-visitor isolation', 'Incident, memory and integrity surfaces', 'Email support'],
    highlighted: true,
  },
  {
    name: 'Enterprise',
    price: 'Custom',
    cadence: 'deployment',
    blurb: 'Private deployment with the multi-tenant, auditable foundation the platform is designed for.',
    cta: { label: 'Talk to us', to: '/contact' },
    features: ['SSO and per-user accounts (roadmap)', 'PostgreSQL with row-level security', 'Distributed rate limiting (roadmap)', 'Private deployment & audit'],
    highlighted: false,
  },
]

function PricingPage() {
  return (
    <MarketingPage
      title="Pricing"
      description="Indicative plans for Relapse: a free self-hosted community edition, a per-seat team workspace, and a custom enterprise deployment."
    >
      <PageHero
        eyebrow="Pricing"
        title={<>Start free. <span className="gradient-text">Scale when it earns it.</span></>}
        lead="Relapse is a working build, so treat these as indicative rather than a validated price list. The structural claim is the interesting one: the more the agent learns, the fewer model calls it makes."
      />
      <Band eyebrow="Plans" title="Three ways to run it">
        <div className="grid gap-5 lg:grid-cols-3">
          {PLANS.map((plan) => (
            <div
              key={plan.name}
              className={
                plan.highlighted
                  ? 'relative flex flex-col rounded-2xl border border-[color-mix(in_oklab,var(--brand-2)_50%,var(--stroke-2))] bg-[var(--panel-2)] p-6 shadow-[var(--shadow-lg)]'
                  : 'relative flex flex-col rounded-2xl border border-[var(--stroke)] bg-[var(--panel)] p-6'
              }
            >
              {plan.highlighted && <span className="pill pill-brand absolute -top-3 left-6">Most popular</span>}
              <div className="text-[14px] font-semibold">{plan.name}</div>
              <div className="mt-4 flex items-baseline gap-2">
                <span className="text-[30px] font-semibold tracking-tight">{plan.price}</span>
                <span className="text-[11px] uppercase tracking-[.14em] text-faint">{plan.cadence}</span>
              </div>
              <p className="mt-3 text-[12.5px] leading-relaxed text-muted">{plan.blurb}</p>
              <ul className="mt-5 flex-1 space-y-2.5">
                {plan.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5 text-[12.5px] text-muted">
                    <Check size={15} className="mt-0.5 shrink-0 text-[var(--ok)]" />
                    {f}
                  </li>
                ))}
              </ul>
              <button type="button" className={plan.highlighted ? 'btn btn-primary mt-6 justify-center' : 'btn mt-6 justify-center'} onClick={() => navigate(plan.cta.to)}>
                {plan.cta.label}
              </button>
            </div>
          ))}
        </div>
      </Band>
      <Band eyebrow="Fine print" title="What is not for sale yet">
        <Callout tone="warn" title="No billing, no validated pricing">
          There is no billing system, no metered usage and no signed contract behind these tiers. They express the intended shape of the product — per-seat for teams, private deployment for enterprises — not a quote. Usage-based pricing around Hindsight credits and model tokens is the natural model to confirm with the memory provider.
        </Callout>
      </Band>
      <Band eyebrow="FAQ" title="Common questions">
        <FaqList
          items={[
            { q: 'Does it cost anything to run the demo?', a: 'No. The deterministic offline memory backend and heuristic LLM fallback mean the whole product runs — and is tested — with zero API keys.' },
            { q: 'How is usage billed?', a: 'In a hosted offering the sensible model is per-seat with usage on top, because heavy memory (Hindsight) and model usage sit above the seat. That is a proposal, not a live meter.' },
            { q: 'Can we self-host?', a: 'Yes — the repository is the entire product, and the hosted demo is the same build gated behind operator login.' },
          ]}
        />
      </Band>
      <CtaBand
        title="Try it before you talk to us."
        body="The console is the product. Run the incident timelines, attack the memory, and inspect the consolidated beliefs yourself."
        primary={{ label: 'Open the console', to: '/console', primary: true }}
        secondary={{ label: 'Contact us', to: '/contact' }}
      />
    </MarketingPage>
  )
}

/* ── /security ──────────────────────────────────────────────────────────────── */
function SecurityPage() {
  return (
    <MarketingPage
      title="Security"
      description="Session model, defensive headers, fail-closed private routes, rate limits and the multi-tenant PostgreSQL foundation."
    >
      <PageHero
        eyebrow="Security"
        title={<>Built to <span className="gradient-text">fail closed.</span></>}
        lead="There are no live infrastructure credentials in the application and no remediation execution path. Private routes fail closed when operator auth is not configured, and memory is defended by an explicit trust model."
      />
      <Band eyebrow="Application security" title="The controls that are live">
        <FeatureGrid
          items={[
            { icon: <KeyRound size={16} />, title: 'Signed sessions', body: 'Sessions are HMAC-SHA256 signed. Passwords are verified with scrypt and a constant-time comparison.' },
            { icon: <Lock size={16} />, title: 'Hardened cookies', body: 'HttpOnly, SameSite=Strict (Secure in production), with an eight-hour expiry.' },
            { icon: <Globe size={16} />, title: 'Defensive headers', body: 'Every response sets no-store, nosniff, X-Frame-Options: DENY, a restrictive permissions policy and same-origin resource policy.' },
            { icon: <ShieldAlert size={16} />, title: 'Fail-closed routes', body: 'Private routes return 401 when auth is misconfigured and 503 when it is not set up, rather than leaking access.' },
            { icon: <Eye size={16} />, title: 'Origin checks', body: 'Same-host origin checks reject cross-origin calls to protected paths.' },
            { icon: <ListChecks size={16} />, title: 'Auditable decisions', body: 'Every memory-backed decision carries an integrity report showing quarantined claims and evidence-backed bans.' },
          ]}
        />
      </Band>
      <Band eyebrow="Rate limiting" title="Process-local limits, honestly scoped">
        <DataTable
          head={['Surface', 'Limit']}
          rows={[
            ['API writes', '~30 POSTs per minute per IP'],
            ['Scenario runs', '5 per 10 minutes per IP · 40 per 10 minutes global'],
            ['Operator login', '5 attempts per 15 minutes per IP'],
          ]}
        />
        <div className="mt-6">
          <Callout tone="warn" title="These do not coordinate across instances">
            Limits are held in process memory and reset on restart. Distributed rate limiting is required before a real multi-instance deployment.
          </Callout>
        </div>
      </Band>
      <Band eyebrow="Multi-tenancy" title="The isolation foundation is built, not enabled">
        <Prose>
          <p>
            The PostgreSQL schema is designed for tenant isolation: tenant-owned tables use row-level security, and the runtime enforces
            isolation with <code>SET LOCAL app.workspace_id</code> / <code>app.user_id</code> inside every transaction through a restricted,
            non-login runtime role that must not be a superuser, table owner or BYPASSRLS. This is implemented and covered by CI integration tests.
          </p>
          <p>
            Crucially, the hosted demo does not run this in a multi-tenant way. The operator login is single-account and the database is optional
            and disabled by default. Tenant isolation is a foundation the deployment is designed around, not a live capability of the hosted build.
          </p>
        </Prose>
      </Band>
      <Band eyebrow="Before customer exposure" title="What is explicitly not done">
        <Callout tone="warn" title="Required before any customer exposure">
          A real identity provider, tenant-scoped database sessions and policies, distributed rate limiting, audit retention, CSRF and origin
          hardening at the edge, secret rotation, and operational monitoring.
        </Callout>
      </Band>
      <CtaBand
        title="Inspect it, do not take our word."
        body="The security posture is documented in the repository, and the system status page reports the live runtime configuration."
        primary={{ label: 'View system status', to: '/status', primary: true }}
        secondary={{ label: 'Read the source', to: GITHUB_URL }}
      />
    </MarketingPage>
  )
}

/* ── /docs ──────────────────────────────────────────────────────────────────── */
const DOC_LINKS = [
  { icon: <BookOpen size={18} />, title: 'Judge Q&A and rehearsal guide', body: 'The pitch, the hard questions and the honest answers, written to be rehearsed from.', href: `${GITHUB_URL}/blob/main/docs/JUDGE_QA.md` },
  { icon: <FileText size={18} />, title: 'Why Relapse is different', body: 'The trust tiers, the threat model and the policy loop that separates Relapse from a retrieval chatbot.', href: `${GITHUB_URL}/blob/main/docs/DIFFERENTIATION.md` },
  { icon: <Database size={18} />, title: 'PostgreSQL rollout', body: 'Schema, restricted runtime role, row-level security and the migration path to a transactional source of truth.', href: `${GITHUB_URL}/blob/main/docs/postgres-rollout.md` },
  { icon: <FileCheck2 size={18} />, title: 'Data integrity', body: 'Why retention completes before the ledger is updated, and how a failed remote write cannot masquerade as a local success.', href: `${GITHUB_URL}/blob/main/docs/data-integrity.md` },
  { icon: <Gauge size={18} />, title: 'Benchmark methodology', body: 'What the deterministic benchmark measures, and why it is a regression comparison rather than a production load test.', href: `${GITHUB_URL}/blob/main/docs/benchmarking.md` },
  { icon: <GitCommit size={18} />, title: 'Experiment: version conflation', body: 'The finding Relapse brings back to Hindsight: consolidation needs a scoping contract.', href: `${GITHUB_URL}/blob/main/docs/experiments/hindsight-version-conflation-offline.md` },
]

function DocsPage() {
  return (
    <MarketingPage
      title="Documentation"
      description="Guides, architecture notes and the honest boundary documentation for the Relapse incident-memory agent."
    >
      <PageHero
        eyebrow="Documentation"
        title={<>Read the <span className="gradient-text">thinking</span>, not just the feature list.</>}
        lead="The documents below are the ones a reviewer, judge or engineer should read. Every claim in them is grounded in the repository."
      />
      <Band eyebrow="Guides" title="Start here">
        <CardGrid
          items={DOC_LINKS.map((d) => ({ icon: d.icon, title: d.title, body: d.body, tags: ['Open on GitHub'] }))}
        />
      </Band>
      <Band eyebrow="Quickstart" title="Run it in four commands">
        <CodeBlock>{`git clone ${GITHUB_URL}.git
cd relapse
npm ci
npm run dev          # API on :8787, Vite on :5173

# No API keys? Everything still runs:
RELAPSE_OFFLINE=1 npm run dev`}</CodeBlock>
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <Callout tone="info" title="Verification commands">
            <code>npm run typecheck</code>, <code>npm test</code>, <code>npm run test:e2e</code>, <code>npm run smoke</code> and <code>npm run benchmark</code> all run in CI.
          </Callout>
          <Callout tone="ok" title="Zero-key evaluation">
            The offline memory backend mirrors the Hindsight surface so all of the above runs without credentials.
          </Callout>
        </div>
      </Band>
      <CtaBand
        title="Prefer to explore the product?"
        body="The console is the fastest way to understand what memory changes. Open it and run an incident."
        primary={{ label: 'Open the console', to: '/console', primary: true }}
        secondary={{ label: 'Browse the source', to: GITHUB_URL }}
      />
    </MarketingPage>
  )
}

/* ── /changelog ─────────────────────────────────────────────────────────────── */
const RELEASES = [
  {
    date: '2026-12-28',
    tag: 'v1.0.1',
    title: 'Sidebar scroll, open demo, and consistent authentication',
    points: [
      'Fixed sidebar navigation scrolling — lower nav items and Settings are no longer clipped on short viewports',
      'Production now runs the open judge demo (RELAPSE_PUBLIC_DEMO=1) — no sign-in required for judges',
      'One canonical /login route; /signin redirects there for backward compatibility',
      'Shared session state across all surfaces — header flips Sign in / Sign out the moment auth changes',
      'PostgreSQL shown as a state, not a fault — process-local ledger is informational, not amber',
      'Database misconfiguration can no longer take the service down — degrades to process-local ledger',
    ],
  },
  {
    date: '2026-12-26',
    tag: 'v2',
    title: 'Public product site, integrity lab and Hindsight deep surface',
    points: [
      'Split the app into a public marketing site at / and an operator console under /console',
      'Added the Integrity lab (live red-team) and the Hindsight surface (observations, directives, mental models)',
      'Added public sandbox mode with per-visitor isolated memory banks',
      'Gated production behind operator login',
    ],
  },
  {
    date: '2026-12-19',
    tag: 'v1.2',
    title: 'Multi-page workbench and secure operator product',
    points: [
      'Rebuilt the console as a multi-page workbench (Overview, Incident lab, Memory explorer, Knowledge base, Analytics, Settings)',
      'Turned Relapse into a secure operator product with signed sessions and fail-closed routes',
      'Frontend redesign across the console and landing surfaces',
      'Sharpened the hackathon positioning and demo story',
    ],
  },
  {
    date: '2026-12-18',
    tag: 'v1.1',
    title: 'PostgreSQL persistence, tenant isolation and benchmarks',
    points: [
      'Added PostgreSQL runtime persistence for incidents, decisions, outcomes, audit and outbox',
      'Enforced a restricted PostgreSQL runtime role and tenant isolation with row-level security',
      'Validated schema and isolation in CI integration tests',
      'Added a reproducible multi-scenario benchmark suite',
    ],
  },
]

function ChangelogPage() {
  return (
    <MarketingPage
      title="Changelog"
      description="Release history for Relapse, from PostgreSQL persistence to the public product site and trust surfaces."
    >
      <PageHero
        eyebrow="Changelog"
        title={<>Every release, <span className="gradient-text">in the open.</span></>}
        lead="Relapse is built in public. These entries track the real commits — no marketing dates, no invented milestones."
      />
      <Band eyebrow="Releases" title="Recent history">
        <div className="mx-auto max-w-[80ch]">
          {RELEASES.map((release, index) => (
            <div key={release.date} className="relative grid gap-4 pb-10 pl-8 sm:grid-cols-[130px_1fr] sm:pl-0 sm:pb-12">
              <div className="sm:pr-8 sm:text-right">
                <div className="num text-[12px] text-muted">{release.date}</div>
                <div className="mt-1"><Pill tone="brand">{release.tag}</Pill></div>
              </div>
              <div className="relative border-l border-[var(--stroke-2)] pl-6">
                <span className="absolute -left-[5px] top-1.5 h-2.5 w-2.5 rounded-full bg-[var(--brand-2)]" />
                <h3 className="text-[16px] font-semibold">{release.title}</h3>
                <ul className="mt-3 space-y-2">
                  {release.points.map((p) => (
                    <li key={p} className="flex items-start gap-2.5 text-[12.5px] text-muted">
                      <CircleCheck size={14} className="mt-0.5 shrink-0 text-[var(--ok)]" />
                      {p}
                    </li>
                  ))}
                </ul>
                {index < RELEASES.length - 1 && <div className="hidden" />}
              </div>
            </div>
          ))}
        </div>
      </Band>
      <CtaBand
        title="Follow along on GitHub."
        body="Commits, issues and the full history live in the repository."
        primary={{ label: 'Open the repository', to: GITHUB_URL, primary: true }}
        secondary={{ label: 'Read the docs', to: '/docs' }}
      />
    </MarketingPage>
  )
}

/* ── /blog ──────────────────────────────────────────────────────────────────── */
const POSTS = [
  { icon: <ShieldCheck size={18} />, tag: 'Trust', title: 'Why only verified outcomes may ban a fix', body: 'A memory an attacker can rewrite is a liability. Here is the trust order, and a live attack that fails against it.', to: '/trust' },
  { icon: <Brain size={18} />, tag: 'Design', title: 'Memory that constrains the action space', body: 'Retrieval makes prompts longer. A policy makes the options fewer. The difference is what the agent is allowed to do next.', to: '/how-it-works' },
  { icon: <Database size={18} />, tag: 'Hindsight', title: 'A finding for consolidation: scope by version', body: 'A v1 failure and a v2 success can merge into one wrong belief. The lesson we bring back to Hindsight.', to: `${GITHUB_URL}/blob/main/docs/experiments/hindsight-version-conflation-offline.md` },
]

function BlogPage() {
  const go = (to: string) => {
    if (/^https?:\/\//.test(to)) window.open(to, '_blank', 'noreferrer')
    else navigate(to)
  }
  return (
    <MarketingPage
      title="Insights"
      description="Engineering notes on agent memory, version-scoped evidence and the trust model behind Relapse."
    >
      <PageHero
        eyebrow="Insights"
        title={<>Notes from building a <span className="gradient-text">memory that decides.</span></>}
        lead="Short, technical write-ups from the build. Each one links to the feature or document that demonstrates the claim."
      />
      <Band eyebrow="Latest" title="Writing">
        <CardGrid items={POSTS.map((p) => ({ icon: p.icon, label: p.tag, title: p.title, body: p.body, tags: ['Read'] }))} />
        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          {POSTS.map((p) => (
            <button key={p.title} type="button" className="btn justify-center" onClick={() => go(p.to)}>
              {p.tag} · Read <Send size={13} />
            </button>
          ))}
        </div>
      </Band>
      <CtaBand
        title="More interested in the product?"
        body="The console is where all of this becomes visible: traces, graph, integrity reports and consolidated beliefs."
        primary={{ label: 'Open the console', to: '/console', primary: true }}
        secondary={{ label: 'Documentation', to: '/docs' }}
      />
    </MarketingPage>
  )
}

/* ── /about ─────────────────────────────────────────────────────────────────── */
function AboutPage() {
  return (
    <MarketingPage
      title="About"
      description="Relapse is a memory-backed SRE agent built around one testable idea: an agent's next decision should be different because of what happened."
    >
      <PageHero
        eyebrow="About"
        title={<>One idea, taken <span className="gradient-text">seriously.</span></>}
        lead="Relapse exists to test a single claim: an agent should not merely remember what happened — its next decision should be different because of what happened."
      />
      <Band eyebrow="Why" title="The problem worth solving">
        <Prose>
          <p>
            Incident response already has runbook retrieval, alert summarization and AIOps. Relapse does not claim to invent any of that. It
            attacks a narrower question: when the same failure returns, how should an agent’s past experience change its next decision?
          </p>
          <p>
            The answer here is a memory-to-policy loop built on Hindsight: recall outcomes, classify them by service, signature and version,
            constrain the action space, reuse what is proven, and escalate when the evidence is thin. The sharper finding is what memory should
            be trusted for — verified outcomes, never notes — and it is demonstrated with a live memory-poisoning attack.
          </p>
        </Prose>
      </Band>
      <Band eyebrow="By the numbers" title="Structural facts, not invented metrics">
        <StatBand
          items={[
            { value: '4', label: 'Evidence classes, version-scoped' },
            { value: '3', label: 'Trust tiers, one that decides' },
            { value: '4', label: 'Enforced invariants' },
            { value: '0', label: 'Model tokens for proven reuse' },
          ]}
        />
      </Band>
      <Band eyebrow="Built with" title="The stack">
        <LogoRow
          items={[
            { name: 'Hindsight', note: 'memory', tone: 'brand' },
            { name: 'Node', note: 'runtime' },
            { name: 'TypeScript', note: 'language' },
            { name: 'Fastify', note: 'api' },
            { name: 'React 19', note: 'ui' },
            { name: 'Vite', note: 'build' },
            { name: 'Tailwind v4', note: 'styling' },
            { name: 'd3-force', note: 'graph' },
            { name: 'PostgreSQL', note: 'optional persistence' },
            { name: 'Vitest', note: 'tests' },
            { name: 'Playwright', note: 'e2e' },
          ]}
        />
      </Band>
      <Band eyebrow="Boundaries" title="What Relapse does not claim">
        <Prose>
          <p>It does not invent the incident-management category, and it does not claim that all existing AIOps tools are stateless.</p>
          <p>It does not perform root-cause analysis on arbitrary production telemetry, and it does not execute real infrastructure changes.</p>
          <p>It does not claim production MTTR improvements from a synthetic benchmark. The outcomes are simulated, and the low-level integration — telemetry in, remediation out — is future work.</p>
        </Prose>
      </Band>
      <CtaBand
        title="See the idea run."
        body="The console demonstrates the whole loop without a single API key."
        primary={{ label: 'Open the console', to: '/console', primary: true }}
        secondary={{ label: 'Contact', to: '/contact' }}
      />
    </MarketingPage>
  )
}

/* ── /contact ───────────────────────────────────────────────────────────────── */
function ContactPage() {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [sent, setSent] = useState(false)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const title = encodeURIComponent(`[Relapse] ${name || 'Access request'}`)
    const body = encodeURIComponent(`${message}\n\nFrom: ${name} <${email}>`)
    window.open(`${GITHUB_URL}/issues/new?title=${title}&body=${body}`, '_blank', 'noreferrer')
    setSent(true)
  }

  return (
    <MarketingPage
      title="Contact"
      description="Request access to the hosted workspace or open a thread with the Relapse team."
    >
      <PageHero
        eyebrow="Contact"
        title={<>Request access or <span className="gradient-text">open an issue.</span></>}
        lead="The hosted workspace is login-gated. Use the form to draft a GitHub issue — it opens pre-filled, so nothing is sent anywhere you cannot see."
      />
      <Band eyebrow="Get in touch" title="Two ways to reach us">
        <div className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
          <form onSubmit={submit} className="glass-2 rounded-2xl p-6">
            <div className="grid gap-4">
              <label className="block text-[12px] font-semibold text-muted" htmlFor="contact-name">
                Name
                <input id="contact-name" required value={name} onChange={(e) => setName(e.target.value)} className="input mt-2" placeholder="Your name" />
              </label>
              <label className="block text-[12px] font-semibold text-muted" htmlFor="contact-email">
                Email
                <input id="contact-email" required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="input mt-2" placeholder="you@company.com" />
              </label>
              <label className="block text-[12px] font-semibold text-muted" htmlFor="contact-message">
                Message
                <textarea id="contact-message" required minLength={10} rows={5} value={message} onChange={(e) => setMessage(e.target.value)} className="input mt-2 resize-y" placeholder="What would you like to know?" />
              </label>
              <button type="submit" className="btn btn-primary justify-center">
                <Mail size={14} /> Draft the issue
              </button>
              {sent && <p className="text-[12px] text-[var(--ok)]">A new tab opened with your issue pre-filled. Review it and submit on GitHub.</p>}
            </div>
          </form>
          <div className="grid gap-4">
            <Callout tone="info" title="Prefer GitHub directly?">
              Browse the source, open an issue or start a discussion — it is the fastest channel for technical questions.
            </Callout>
            <div className="grid gap-3">
              <a className="btn justify-between" href={GITHUB_URL} target="_blank" rel="noreferrer">
                <span className="flex items-center gap-2"><GitCommit size={14} /> Source repository</span>
                <span className="text-faint">github.com/manoj-1407/relapse</span>
              </a>
              <a className="btn justify-between" href={`${GITHUB_URL}/issues`} target="_blank" rel="noreferrer">
                <span className="flex items-center gap-2"><Bell size={14} /> Issues & discussions</span>
                <span className="text-faint">open</span>
              </a>
              <button type="button" className="btn justify-between" onClick={() => navigate('/docs')}>
                <span className="flex items-center gap-2"><BookOpen size={14} /> Documentation</span>
                <span className="text-faint">read</span>
              </button>
            </div>
          </div>
        </div>
      </Band>
    </MarketingPage>
  )
}

/* ── /status ────────────────────────────────────────────────────────────────── */
function StatusPage() {
  const { config } = useApp()
  const [health, setHealth] = useState<{ ok: boolean; uptime: number } | null>(null)
  const [syshealth, setSyshealth] = useState<{ memory: { heapUsedMb: number; heapTotalMb: number; heapUsedPct: number; rssMb: number }; cpu: { userMs: number; systemMs: number }; node: string; healthy: boolean } | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    const load = () =>
      Promise.all([api.health(), api.syshealth()])
        .then(([h, s]) => {
          if (alive) {
            setHealth(h)
            setSyshealth(s)
            setFailed(false)
          }
        })
        .catch(() => {
          if (alive) setFailed(true)
        })
    load()
    const timer = setInterval(load, 15000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])

  const uptime = health ? `${Math.floor(health.uptime / 60)}m ${Math.round(health.uptime % 60)}s` : '—'
  const apiState = failed ? { tone: 'warn' as const, label: 'Unreachable' } : health ? { tone: 'ok' as const, label: 'Operational' } : { tone: 'muted' as const, label: 'Checking…' }

  return (
    <MarketingPage title="System status" description="Live runtime status for the Relapse API, memory layer and persistence.">
      <PageHero
        eyebrow="System status"
        title={<>Live runtime, <span className="gradient-text">no makeup.</span></>}
        lead="This page polls the running service and reports what it actually configured — memory mode, model, persistence and uptime."
        meta={
          <div className="flex flex-wrap items-center gap-3">
            <Pill tone={apiState.tone} dot live={apiState.tone === 'ok'}>API · {apiState.label}</Pill>
            {health && <span className="num text-[12px] text-faint">uptime {uptime}</span>}
          </div>
        }
      />
      <Band eyebrow="Components" title="Current configuration">
        <DataTable
          head={['Component', 'State', 'Detail']}
          rows={[
            ['API', <Pill tone={apiState.tone} dot key="api">{apiState.label}</Pill>, health ? `uptime ${uptime}` : 'Awaiting first response'],
            ['Memory', config ? <Pill tone={config.offline ? 'warn' : 'ok'} key="mem">{config.memoryMode}</Pill> : '—', config ? (config.offline ? 'Deterministic offline backend' : 'Hindsight memory') : 'Loading configuration'],
            ['Hindsight', config ? <Pill tone={config.memoryOnline ? 'ok' : 'warn'} key="hs">{config.memoryOnline ? 'connected' : 'not connected'}</Pill> : '—', 'Semantic memory lifecycle'],
            ['Model', config ? <span className="num">{config.model}</span> : '—', config ? (config.llmOnline ? 'provider reachable' : 'heuristic fallback active') : 'Loading configuration'],
            ['Persistence', config ? <Pill tone={config.database?.online ? 'ok' : 'muted'} key="db">{config.database?.online ? 'PostgreSQL' : 'process-local'}</Pill> : '—', 'Exact ledger mirror'],
            ['Access', config ? <Pill tone="brand" key="ac">{config.publicDemo ? 'public demo' : config.auth?.configured ? 'operator login' : 'unconfigured'}</Pill> : '—', 'How the console is gated'],
            ['Heap', syshealth ? <Pill tone={syshealth.memory.heapUsedPct < 80 ? 'ok' : syshealth.memory.heapUsedPct < 90 ? 'warn' : 'bad'} key="heap">{syshealth.memory.heapUsedPct}%</Pill> : '—', syshealth ? `${syshealth.memory.heapUsedMb} MB / ${syshealth.memory.heapTotalMb} MB · RSS ${syshealth.memory.rssMb} MB` : 'Awaiting metrics'],
            ['Runtime', syshealth ? <span className="mono text-[11px]" key="rt">{syshealth.node}</span> : '—', syshealth ? `CPU user ${syshealth.cpu.userMs} ms · system ${syshealth.cpu.systemMs} ms` : ''],
          ]}
        />
      </Band>
      <Band eyebrow="Runtime" title="Reports, not secrets">
        <Prose>
          <p>
            The status page reads <code>/api/health</code> and <code>/api/config</code> from the same origin. It never exposes environment
            variables or credentials — only whether a component is configured and reachable.
          </p>
          <p>
            A production deployment would add an external status provider and alerting; this page is the in-app, honest version of that view.
          </p>
        </Prose>
      </Band>
      <CtaBand
        title="Everything green?"
        body="When the API is operational, open the console and run an incident end to end."
        primary={{ label: 'Open the console', to: '/console', primary: true }}
        secondary={{ label: 'Refresh status', onClick: () => window.location.reload() }}
      />
    </MarketingPage>
  )
}

/* ── /privacy and /terms ────────────────────────────────────────────────────── */
function PrivacyPage() {
  return (
    <MarketingPage title="Privacy" description="What data the Relapse demo handles: synthetic incidents, an operator session cookie, and no real customer records.">
      <PageHero eyebrow="Legal" title="Privacy notice" lead="A short, honest notice for a demonstration build." />
      <Band eyebrow="Data" title="What this application handles">
        <Prose>
          <p><strong>No real customer data.</strong> The incidents, services and outcomes in this build are synthetic. There are no production telemetry records and no customer records stored.</p>
          <p><strong>A session cookie.</strong> Signing in as the operator sets a signed, HttpOnly session cookie. In public demo mode an anonymous visitor cookie scopes an isolated sandbox. Both are used only to serve your own requests.</p>
          <p><strong>Memory content.</strong> Incident outcomes and any postmortem notes you teach are retained in the configured memory backend (Hindsight, or the in-process offline mirror) so the agent can reason about them.</p>
          <p><strong>No third-party ad tracking.</strong> The application does not embed advertising or behavioural analytics.</p>
        </Prose>
      </Band>
      <Band eyebrow="Contact" title="Questions">
        <Prose>
          <p>For any privacy question, reach out through the channels on the contact page, or open an issue in the source repository.</p>
        </Prose>
      </Band>
    </MarketingPage>
  )
}

function TermsPage() {
  return (
    <MarketingPage title="Terms" description="Terms of use for the Relapse demonstration build: a controlled simulator with no warranty.">
      <PageHero eyebrow="Legal" title="Terms of use" lead="Plain terms for a demonstration build." />
      <Band eyebrow="Usage" title="The essentials">
        <Prose>
          <p><strong>Demonstration software.</strong> Relapse is provided as a working build for evaluation. It is offered as-is, without warranty of any kind.</p>
          <p><strong>Simulation only.</strong> The agent recommends and scores remediation actions in a controlled simulation. It does not connect to live infrastructure, execute remediation, or change production systems. Do not rely on it for real operational decisions in its current form.</p>
          <p><strong>No service level.</strong> The hosted instance is a demo. There is no uptime commitment, no data-retention commitment and no support guarantee.</p>
          <p><strong>Your responsibility.</strong> You are responsible for anything you teach the agent and for how you use its output. Never enter secrets or production credentials into the notes or postmortem inputs.</p>
        </Prose>
      </Band>
    </MarketingPage>
  )
}

/* ── 404 ────────────────────────────────────────────────────────────────────── */
function NotFoundPage() {
  return (
    <MarketingPage title="Page not found" description="The page you were looking for does not exist.">
      <PageHero
        eyebrow="404"
        title={<>This page <span className="gradient-text">does not exist.</span></>}
        lead="The link may be outdated or mistyped. Try the product overview, the documentation, or open the operator console."
        actions={[
          { label: 'Back to home', to: '/', primary: true },
          { label: 'Documentation', to: '/docs' },
        ]}
      />
      <Band eyebrow="Popular" title="Where most people go next">
        <FeatureGrid
          items={[
            { icon: <ShieldCheck size={16} />, title: 'Product', body: 'What memory changes, in six concrete behaviours.' },
            { icon: <Brain size={16} />, title: 'How it works', body: 'The memory-to-policy loop, stage by stage.' },
            { icon: <Swords size={16} />, title: 'Trust', body: 'Evidence over assertion, proven by a live red-team.' },
            { icon: <TerminalSquare size={16} />, title: 'Console', body: 'Run an incident and watch the decision change.' },
          ]}
        />
        <div className="mt-6 flex flex-wrap gap-3">
          {[
            { label: 'Product', to: '/product' },
            { label: 'How it works', to: '/how-it-works' },
            { label: 'Trust', to: '/trust' },
            { label: 'Pricing', to: '/pricing' },
            { label: 'Docs', to: '/docs' },
          ].map((l) => (
            <button key={l.to} type="button" className="btn btn-sm" onClick={() => navigate(l.to)}>
              {l.label}
            </button>
          ))}
        </div>
      </Band>
    </MarketingPage>
  )
}

/* ── Route table ────────────────────────────────────────────────────────────── */
export const ROUTES: Route[] = [
  { path: '/product', title: 'Product', description: 'Version-aware decision policy for incident-response agents.', component: ProductPage },
  { path: '/compare', title: 'Why Relapse', description: 'How version-aware, evidence-graded memory differs from a stateless agent, a generic vector-memory layer and a runbook wiki.', component: ComparePage },
  { path: '/roadmap', title: 'Roadmap', description: 'What is shipped, what is blocked, and what is planned for Relapse.', component: RoadmapPage },
  { path: '/how-it-works', title: 'How it works', description: 'The memory-to-policy loop, stage by stage.', component: HowItWorksPage },
  { path: '/demo', title: 'Live proof', description: 'Run a real scripted incident: a stateless agent against a memory-backed one.', component: DemoPage },
  { path: '/trust', title: 'Trust', description: 'Evidence over assertion, proven by a live red-team.', component: TrustPage },
  { path: '/benchmark', title: 'Benchmark', description: 'RepeatBench: an open benchmark for repeated-failure behaviour, reproducible from a clean clone.', component: BenchmarkPage },
  { path: '/replay', title: 'Replay', description: 'Replay your own incident history through Agent Guard and see which failed fixes it would have stopped.', component: ReplayPage },
  { path: '/architecture', title: 'Architecture', description: 'The memory-to-policy loop, the evidence model and the deployment topology.', component: ArchitecturePage },
  { path: '/integrations', title: 'Integrations', description: 'The stack Relapse runs on, and the adapters still on the roadmap.', component: IntegrationsPage },
  { path: '/use-cases', title: 'Use cases', description: 'Where operational memory is most valuable.', component: UseCasesPage },
  { path: '/impact', title: 'Impact', description: 'An illustrative ROI model for memory-backed incident response.', component: ImpactPage },
  { path: '/pricing', title: 'Pricing', description: 'Indicative plans for the Relapse incident-memory agent.', component: PricingPage },
  { path: '/security', title: 'Security', description: 'Session model, defensive headers and the multi-tenant foundation.', component: SecurityPage },
  { path: '/docs', title: 'Documentation', description: 'Guides and architecture notes for Relapse.', component: DocsPage },
  { path: '/docs/api', title: 'API explorer', description: 'Explore and call the live Relapse API from the browser.', component: ApiExplorerPage },
  { path: '/guard', title: 'Agent Guard', description: 'Ask Agent Guard to clear a proposed action before it runs: a real verdict, the evidence behind it and a second call that records what actually happened.', component: GuardPage },
  { path: '/developers', title: 'Developers', description: 'Attach any agent to Agent Guard: a remote MCP endpoint, a local stdio bridge, or a dependency-free TypeScript SDK.', component: DevelopersPage },
  { path: '/glossary', title: 'Glossary', description: 'The vocabulary of Relapse: evidence states, version scope, the memory-to-policy loop and the guardrails.', component: GlossaryPage },
  { path: '/faq', title: 'Frequently asked questions', description: 'The questions reviewers actually ask about Relapse, answered directly.', component: FaqPage },
  { path: '/changelog', title: 'Changelog', description: 'Release history for Relapse.', component: ChangelogPage },
  { path: '/blog', title: 'Insights', description: 'Engineering notes on agent memory and trust.', component: BlogPage },
  { path: '/about', title: 'About', description: 'The idea behind Relapse.', component: AboutPage },
  { path: '/contact', title: 'Contact', description: 'Request access or open an issue.', component: ContactPage },
  { path: '/status', title: 'System status', description: 'Live runtime status for the Relapse service.', component: StatusPage },
  { path: '/privacy', title: 'Privacy', description: 'Privacy notice for the Relapse demo.', component: PrivacyPage },
  { path: '/terms', title: 'Terms', description: 'Terms of use for the Relapse demo.', component: TermsPage },
  { path: '/login', title: 'Sign in', description: 'Sign in to the Relapse operator workspace.', component: LoginPage },
  { path: '/signup', title: 'Get access', description: 'Try the open demo or request operator access to Relapse.', component: SignUpPage },
  { path: '/signin', title: 'Sign in', description: 'Redirect to the canonical sign-in page.', component: SignInRedirect },
]

/**
 * Resolve a path to its content page, or the 404 page when nothing matches.
 * Exported so the router can lazy-load the whole content-page chunk without
 * pulling every marketing page into the landing-page bundle.
 */
export function RouteView({ path }: { path: string }) {
  const Page = ROUTES.find((r) => r.path === path)?.component
  return Page ? <Page /> : <NotFoundPage />
}

export { NotFoundPage }
