import type { ReactNode } from 'react'
import { AlertTriangle, BadgeCheck, Ban, Clock, GitBranch, ShieldCheck } from 'lucide-react'
import { GuardLab } from '../components/console/GuardLab'
import { Band, Callout, CardGrid, CodeBlock, CtaBand, PageHero, Prose, StatBand } from './blocks'
import { MarketingPage } from './chrome'

const VERDICTS: { icon: ReactNode; label: string; title: string; body: string }[] = [
  { icon: <Ban size={18} />, label: 'BLOCK', title: 'Verified to fail here', body: 'A recorded failure for this signature on this exact version. Removed from the action space before it can run.' },
  { icon: <BadgeCheck size={18} />, label: 'ALLOW', title: 'Cleared, with evidence', body: 'No failure on record, or a verified success for this version. Memory does not stand in the way.' },
  { icon: <Clock size={18} />, label: 'STALE', title: 'True once, not now', body: 'The fix worked on an older version. It is historical evidence, not proof for the version in front of you.' },
  { icon: <AlertTriangle size={18} />, label: 'ESCALATE', title: 'A human decides', body: 'Too many distinct actions already failed, or a policy rule requires approval. It lands in the operator queue.' },
]

const CURL = `curl -s http://localhost:8787/api/guard \\
  -H 'content-type: application/json' \\
  -d '{
    "domain": "sre",
    "subject": "checkout-api",
    "context": { "version": "v9", "signature": "db-pool-exhaustion", "env": "prod" },
    "proposedAction": "raise_pool_size"
  }'

# → { "verdict": "escalate", "policy": { "rule": "neverAutoRunInProd", ... },
#     "evidence": [...], "alternatives": [...] }`

/**
 * The public Agent Guard surface: the same workbench the operator console ships,
 * embedded on the marketing site so a first-time visitor can ask the guard a real
 * question. On a login-gated deployment the widget asks for an operator session
 * instead of failing silently.
 */
export function GuardPage() {
  return (
    <MarketingPage
      title="Agent Guard"
      description="Ask Agent Guard to clear a proposed action before it runs: a real verdict, the evidence behind it, and a second call that records what actually happened."
    >
      <PageHero
        eyebrow="AGENT GUARD"
        title={<>Ask the guard <span className="gradient-text">before</span> the agent acts.</>}
        lead="Agent Guard is the enforceable layer: memory in, a verdict out. Any agent — SRE, coding or CI — calls it before it touches production, and gets back a decision with the evidence behind it."
        actions={[
          { label: 'Try it now', primary: true, onClick: () => document.getElementById('try')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) },
          { label: 'Read the API contract', to: '/docs/api' },
          { label: 'Attach your agent', to: '/developers' },
        ]}
        meta={<span className="mono">POST /api/guard → allow · block · stale · escalate</span>}
      />

      <Band id="try" eyebrow="LIVE" title="Guard a real action, right here" lead="This is the real API, not a mock. Compose a call, read the verdict, then record what actually happened and watch memory change the next answer on the same screen.">
        <GuardLab />
        <div className="mt-6">
          <Callout tone="brand" title="Honest by construction">
            The verdicts are computed by the shipping guard: exact ledger rows for the version, then a policy overlay that can only make an answer stricter. If the deployment is login-gated, the widget asks for an operator session rather than inventing a result.
          </Callout>
        </div>
      </Band>

      <Band eyebrow="THE DECISION" title="Four verdicts, one evidence order" lead="Every verdict is explained by evidence ranked from strongest to weakest, so a reviewer can audit the answer instead of trusting it.">
        <CardGrid items={VERDICTS} />
      </Band>

      <Band eyebrow="ONE CALL, ANY AGENT" title="A single endpoint an agent can call" lead="Guard runs wherever memory lives — in-process, over HTTP, or through the MCP tools an assistant already speaks.">
        <div className="grid gap-5 lg:grid-cols-[1.15fr_.85fr]">
          <CodeBlock>{CURL}</CodeBlock>
          <div className="space-y-3">
            <StatBand items={[{ value: '3', label: 'Domains: sre · coding · ci' }, { value: '4', label: 'Verdicts, never a guess' }, { value: '12', label: 'Evidence rows returned, max' }, { value: '0', label: 'Secrets stored: redacted on the way in' }]} />
            <Prose>
              <p>The guard returns the proposed action, the version it was judged against, the reason for the verdict, verified alternatives that actually worked on that version, and — when a policy rule tightened the answer — the rule by name.</p>
            </Prose>
          </div>
        </div>
      </Band>

      <Band eyebrow="CLOSE THE LOOP" title="The verdict is only half of it" lead="An agent reports what really happened after it ran. That outcome lands in the same verified tier the incident engine writes, so the next guard call is a little wiser.">
        <CardGrid
          items={[
            { icon: <ShieldCheck size={18} />, title: 'Guard', body: 'Before acting, the agent asks. Memory answers with a verdict and the evidence behind it.' },
            { icon: <GitBranch size={18} />, title: 'Act', body: 'The agent runs the action — or a verified alternative the guard pointed it toward.' },
            { icon: <BadgeCheck size={18} />, title: 'Record', body: 'The real outcome is written back. A failure retires that action for this version; a success promotes it.' },
          ]}
        />
      </Band>

      <CtaBand
        title="See the guard inside the workspace"
        body="The full console adds the incident lab, the memory explorer, the approval queue and the integrity lab around the same guard."
        primary={{ label: 'Open the console', to: '/console' }}
        secondary={{ label: 'Why this is different', to: '/compare' }}
      />
    </MarketingPage>
  )
}
