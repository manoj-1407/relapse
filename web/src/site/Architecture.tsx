import { Brain, Database, GitBranch, Layers, ScanSearch, ShieldCheck, Sparkles, Waypoints } from 'lucide-react'
import { Band, Callout, CodeBlock, CtaBand, DataTable, PageHero, Prose, Split, Steps } from './blocks'
import { MarketingPage } from './chrome'

const LOOP = [
  { icon: <ScanSearch size={16} />, title: 'Incident arrives', body: 'A service, a failure signature and a version define the problem.' },
  { icon: <Brain size={16} />, title: 'Recall from Hindsight', body: 'Memory is queried for outcomes on this signature and adjacent services.' },
  { icon: <ShieldCheck size={16} />, title: 'Classify evidence', body: 'Each recall is scored proven, banned, stale or a transfer candidate.' },
  { icon: <Layers size={16} />, title: 'Constrain the policy', body: 'Banned actions are removed; proven ones are reused before any model call.' },
  { icon: <Waypoints size={16} />, title: 'Decide and act', body: 'The agent emits one action, or escalates when evidence runs out.' },
  { icon: <GitBranch size={16} />, title: 'Write back', body: 'The verified outcome is recorded for the next time this signature appears.' },
]

export function ArchitecturePage() {
  return (
    <MarketingPage
      title="Architecture"
      description="How Relapse turns incident history into constrained decisions: the memory-to-policy loop, the evidence model, and the storage and deployment topology."
    >
      <PageHero
        eyebrow="Architecture"
        title={<>A closed loop from memory <span className="gradient-text">to decision to memory.</span></>}
        lead="Relapse is not a chat wrapper around a model. It is a decision pipeline where recalled outcomes change which actions are legal. Every stage below is implemented and observable in the running system."
      />

      <Band eyebrow="The loop" title="One incident, six stages" lead="The same pipeline runs for a single incident, a scripted scenario or the live console.">
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {LOOP.map((s, i) => (
            <div key={s.title} className="relative rounded-2xl border border-[var(--stroke)] bg-[var(--panel)] p-5">
              <div className="flex items-center justify-between">
                <span className="grid h-9 w-9 place-items-center rounded-[11px] border border-[var(--stroke-2)] bg-[var(--panel-2)] text-[var(--brand-2)]">{s.icon}</span>
                <span className="num text-[24px] font-semibold leading-none text-[var(--stroke-3)]">0{i + 1}</span>
              </div>
              <h3 className="mt-4 text-[15px] font-semibold">{s.title}</h3>
              <p className="mt-2 text-[12.5px] leading-relaxed text-muted">{s.body}</p>
            </div>
          ))}
        </div>
      </Band>

      <Band eyebrow="Evidence model" title="Four classes decide what memory may do">
        <DataTable
          head={['Class', 'Meaning', 'Effect on the decision']}
          rows={[
            ['Proven', 'A fix verified on this exact signature and version.', 'Reused directly — often with no model call.'],
            ['Banned', 'An action that failed for this signature on the current version.', 'Removed from the allowed set. Cannot be suggested.'],
            ['Stale', 'A success recorded against a different version.', 'Treated as a hint, never as proof.'],
            ['Transfer', 'A fix proven elsewhere for the same signature and version.', 'Transferred in, with its failures still counting against it.'],
          ]}
        />
        <div className="mt-5">
          <Callout tone="ok" title="Bans require verification">
            A postmortem note is an assertion, not a fact. Assertions can inform a decision but can never ban a working fix — the
            only path to a ban is a verified failure. This is what the live red-team attack tries to break.
          </Callout>
        </div>
      </Band>

      <Band eyebrow="Storage" title="Two memories, one ledger" align="left">
        <Split
          eyebrow="Semantic + exact"
          title="Hindsight for meaning, Postgres for truth"
          body="Hindsight holds semantic memory — observations, directives and living runbooks — and answers recall. An exact ledger mirrors every verified outcome so decisions are auditable and reproducible even when the semantic layer is unreachable."
          bullets={[
            'Hindsight banks are namespaced per workspace and per sandbox',
            'The exact ledger is the source of truth for bans and proofs',
            'PostgreSQL persists incidents, decisions and outcomes with row-level security',
            'The service degrades to escalate when memory cannot be reached',
          ]}
          aside={
            <div className="rounded-2xl border border-[var(--stroke)] bg-[var(--panel)] p-5">
              <div className="flex items-center gap-2 text-[var(--brand-2)]"><Database size={16} /><span className="text-[12px] font-semibold uppercase tracking-[.14em]">Postgres schema</span></div>
              <div className="mono mt-3 space-y-1 text-[11.5px] text-[var(--fg-2)]">
                {['workspaces', 'memberships', 'incidents', 'agent_decisions', 'remediation_outcomes', 'incident_events', 'audit_events', 'outbox_events', 'idempotency_records', 'interactive_sessions'].map((t) => (
                  <div key={t} className="flex items-center gap-2"><span className="text-[var(--brand-2)]">▸</span>{t}</div>
                ))}
              </div>
            </div>
          }
        />
      </Band>

      <Band eyebrow="Isolation" title="Tenant-scoped by construction" lead="The isolation foundation is built into the schema and runtime role, not enabled in the hosted demo — the demo runs a single operator account with the database disabled by default.">
        <Steps
          columns={3}
          items={[
            { n: '01', icon: <ShieldCheck size={16} />, title: 'Signed sessions', body: 'An HMAC-SHA256 cookie identifies the operator; scrypt verifies the password; login is rate-limited.' },
            { n: '02', icon: <Layers size={16} />, title: 'Row-level security', body: 'Queries run under a restricted role with the workspace id set per transaction, so one tenant cannot read another.' },
            { n: '03', icon: <Sparkles size={16} />, title: 'Sandboxed demos', body: 'Public visitors get an isolated, ephemeral memory bank. The live-demo endpoint never touches the operator session.' },
          ]}
        />
      </Band>

      <Band eyebrow="Deployment" title="One image, three surfaces">
        <div className="grid gap-4 lg:grid-cols-3">
          {[
            { tag: 'Marketing', title: 'Static-first site', body: 'The SPA is served from the same Fastify origin with a strict Content-Security-Policy. Deep links fall back to index.html.' },
            { tag: 'API', title: 'Fastify 5 service', body: 'JSON + Server-Sent Events endpoints, Prometheus metrics, an OpenAPI 3.1 contract and health/readiness probes.' },
            { tag: 'Memory', title: 'Hindsight + Postgres', body: 'Semantic recall and an exact ledger, with graceful escalation when either layer is unavailable.' },
          ].map((c) => (
            <div key={c.tag} className="rounded-2xl border border-[var(--stroke)] bg-[var(--panel)] p-5">
              <div className="text-[10px] font-semibold uppercase tracking-[.16em] text-[var(--brand-2)]">{c.tag}</div>
              <h3 className="mt-2 text-[15px] font-semibold">{c.title}</h3>
              <p className="mt-2 text-[12.5px] leading-relaxed text-muted">{c.body}</p>
            </div>
          ))}
        </div>
        <div className="mt-6">
          <CodeBlock>{`# The decision contract, in one line
incident(service, signature, version) -> recalled evidence -> { legal actions } -> action | escalate

# Memory is a constraint, not a suggestion:
#   proven  -> reuse (no model call)
#   banned  -> removed from the allowed set
#   stale   -> hint, not proof
#   transfer-> imported across services, failures included`}</CodeBlock>
        </div>
      </Band>

      <Band eyebrow="Observability" title="If it isn't measured, it isn't claimed">
        <Prose>
          <p>
            The service exposes <code>/api/metrics</code> for Prometheus, <code>/api/health</code> and <code>/api/ready</code> for
            probes, and <code>/api/openapi.json</code> for the contract. The console computes resolution, simulated MTTR, repeated
            mistakes and memory-hit rate from the same data the agent uses.
          </p>
          <p>
            Every number on this site is either computed from the running service or a clearly-labelled illustrative model. Nothing
            is a mock-up.
          </p>
        </Prose>
      </Band>

      <CtaBand
        title="See the loop run"
        body="The live proof page drives the pipeline end to end and shows the difference memory makes, incident by incident."
        primary={{ label: 'Run the live proof', to: '/demo', primary: true }}
        secondary={{ label: 'Explore the API', to: '/docs/api' }}
      />
    </MarketingPage>
  )
}
