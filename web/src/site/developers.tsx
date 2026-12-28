import type { ReactNode } from 'react'
import { Package, Plug, TerminalSquare } from 'lucide-react'
import { Band, Callout, CardGrid, CodeBlock, CtaBand, DataTable, PageHero, StatBand } from './blocks'
import { MarketingPage } from './chrome'

/** The four MCP tools, exactly as registered in server/src/mcp.ts. */
const TOOLS: { name: string; args: string; returns: ReactNode }[] = [
  { name: 'guard_action', args: 'domain, subject, version, signature, proposedAction', returns: 'A verdict — allow · block · stale · escalate — the evidence behind it, and the safer actions verified on that version.' },
  { name: 'recommend_action', args: 'domain, subject, version, signature', returns: 'The actions verified to work on that version, best-first. When none are on record it says so; the guard does not invent one.' },
  { name: 'explain_verdict', args: 'domain, subject, version, signature, proposedAction', returns: 'The same verdict written out, grouped by trust class: verified outcomes, then observations, then assertions.' },
  { name: 'record_outcome', args: 'the guard arguments, plus outcome (worked · failed) and an optional note', returns: 'Confirmation, and how many secrets were redacted from the note before it reached memory.' },
]

const REMOTE = `POST /mcp                    # also GET and DELETE
mcp-session-id: <session>    # returned on the first POST; reuse it

# A session is stateful: guard and record share one memory bank.
# Open in public demo mode. A login-gated deployment answers
# 401 until an operator session cookie is present.`

const STDIO = `{
  "mcpServers": {
    "relapse": {
      "command": "npm",
      "args": ["run", "mcp"],
      "cwd": "/path/to/relapse",
      "env": {
        "RELAPSE_API_URL": "http://127.0.0.1:8787",
        "RELAPSE_API_SESSION": "<operator session cookie>"
      }
    }
  }
}`

const SDK = `import { RelapseClient, GuardBlockedError } from '@relapse/guard'

const relapse = new RelapseClient({ baseUrl: 'http://127.0.0.1:8787' })
// On a gated deployment: await relapse.login(email, password)

try {
  // Rejects with GuardBlockedError on a block or escalate verdict.
  await relapse.guardOrThrow({
    domain: 'sre',
    subject: 'checkout-api',
    context: { version: 'v9', signature: 'db-pool-exhaustion' },
    proposedAction: 'raise_pool_size',
  })
  // Only now is it safe to run the action.
} catch (err) {
  if (err instanceof GuardBlockedError) {
    // Read err.result.alternatives and act on a verified one instead.
  }
}

// The other half: report what actually happened.
await relapse.record({
  domain: 'sre',
  subject: 'checkout-api',
  context: { version: 'v9', signature: 'db-pool-exhaustion' },
  action: 'raise_pool_size',
  outcome: 'failed',
})`

/**
 * The developer surface: the three real ways to attach an agent to the guard,
 * and the exact tool contract each one speaks. Everything shown here exists in
 * the repository — the remote MCP mount, the stdio bridge and the SDK package.
 */
export function DevelopersPage() {
  return (
    <MarketingPage
      title="Developers"
      description="Attach any agent to Relapse Agent Guard: a remote MCP endpoint, a local stdio bridge, or a dependency-free TypeScript SDK."
    >
      <PageHero
        eyebrow="FOR DEVELOPERS"
        title={<>One guard call. <span className="gradient-text">Any agent.</span></>}
        lead="Relapse exposes the same primitive three ways: a remote MCP endpoint, a local stdio bridge and a typed SDK. An agent asks whether it may run an action, then reports what happened. There is no fourth thing to learn."
        actions={[
          { label: 'Try it live', primary: true, to: '/guard' },
          { label: 'Open the API explorer', to: '/docs/api' },
        ]}
        meta={<span className="mono">POST /mcp · npm run mcp · @relapse/guard</span>}
      />

      <Band eyebrow="THREE WAYS IN" title="Pick the transport your agent already speaks" lead="All three carry the same request and return the same verdict. A guard answer you see in the console is the answer an agent gets in its room.">
        <CardGrid
          items={[
            {
              icon: <Plug size={18} />,
              label: 'Remote',
              title: 'MCP over HTTP',
              body: 'Attach any MCP client to POST /mcp. Sessions are stateful, so guard → record shares one memory bank. Requires no local install: the deployment owns memory.',
              tags: ['POST /mcp', 'streamable HTTP', 'mcp-session-id'],
            },
            {
              icon: <TerminalSquare size={18} />,
              label: 'Local',
              title: 'stdio bridge',
              body: 'npm run mcp spawns a stdio MCP server in your agent runtime and drives a Relapse deployment through the shipped SDK. Configure it with a URL and a session, or operator credentials.',
              tags: ['npm run mcp', 'stdio', 'RELAPSE_API_URL'],
            },
            {
              icon: <Package size={18} />,
              label: 'Typed',
              title: 'TypeScript SDK',
              body: 'packages/sdk ships @relapse/guard: guard(), guardOrThrow() and record(), with no runtime dependencies. It uses global fetch, so it runs on Node 18+ and in the browser.',
              tags: ['@relapse/guard', 'zero dependencies', 'types included'],
            },
          ]}
        />
      </Band>

      <Band eyebrow="THE TOOLS" title="Four tools, and nothing else" lead="The MCP surface is deliberately the same primitive as the HTTP API: ask before an action runs, report what happened afterwards. Both transports register this exact list.">
        <DataTable
          head={['Tool', 'Arguments', 'What it returns']}
          rows={TOOLS.map((t) => [<span className="mono">{t.name}</span>, <span className="mono text-[11.5px] text-faint">{t.args}</span>, t.returns])}
        />
        <div className="mt-6">
          <Callout tone="brand" title="Tested at the same contract, not a parallel one">
            The server test suite covers the guard over HTTP and over MCP against the same verdict logic, so the two cannot drift apart. Run <code>npm test</code> and read <code>server/test/guard-api.test.ts</code> and <code>server/test/mcp.test.ts</code>.
          </Callout>
        </div>
      </Band>

      <Band eyebrow="CONNECT AN AGENT" title="A URL, or two lines of config" lead="Point a remote client at the mount, or let the bridge run locally inside the agent runtime you already use.">
        <div className="grid gap-5 lg:grid-cols-2">
          <div>
            <div className="eyebrow mb-3">REMOTE · STREAMABLE HTTP</div>
            <CodeBlock>{REMOTE}</CodeBlock>
          </div>
          <div>
            <div className="eyebrow mb-3">LOCAL · STDIO BRIDGE</div>
            <CodeBlock>{STDIO}</CodeBlock>
          </div>
        </div>
        <div className="mt-6">
          <Callout tone="info" title="Works with the client you have">
            Claude Code, Cursor, Trae and any ACP or MCP-speaking agent attach the same way — the bridge is a normal stdio server, so it appears in the client’s own server list. Nothing about Relapse is client-specific.
          </Callout>
        </div>
      </Band>

      <Band eyebrow="IN YOUR CODE" title="The SDK is the same two calls" lead="Guard before you act, record after. guardOrThrow turns a refusal into an exception you must handle, so a blocked action cannot slip through on the happy path.">
        <div className="grid gap-5 lg:grid-cols-[1.25fr_.75fr]">
          <CodeBlock>{SDK}</CodeBlock>
          <div className="space-y-4">
            <StatBand
              items={[
                { value: '3', label: 'Transports, one contract' },
                { value: '4', label: 'MCP tools, no more' },
                { value: '0', label: 'SDK runtime dependencies' },
                { value: '3', label: 'Domains: sre · coding · ci' },
              ]}
            />
            <Callout tone="ok" title="Nothing leaves your boundary">
              The guard returns a decision and the evidence behind it. The SDK does not execute remediation and connects to no infrastructure — your agent still runs the action, or a verified alternative.
            </Callout>
          </div>
        </div>
      </Band>

      <CtaBand
        title="Wire the guard into your agent"
        body="Start on the public page, read the contract, then point your MCP client or the SDK at the deployment. The first call is a real verdict, not a sample."
        primary={{ label: 'Guard an action live', to: '/guard' }}
        secondary={{ label: 'Read the source', to: 'https://github.com/manoj-1407/relapse' }}
      />
    </MarketingPage>
  )
}
