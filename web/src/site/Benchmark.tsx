import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import type { BenchAgentRun, BenchDomain, BenchTotals, RepeatBenchLeaderboard } from '../lib/types'
import { Pill } from '../components/ui/Primitives'
import { Band, Callout, CodeBlock, CtaBand, DataTable, PageHero, Prose, StatBand } from './blocks'
import { MarketingPage } from './chrome'
import { GITHUB_URL } from './nav'

const DOMAINS: BenchDomain[] = ['sre', 'coding', 'ci']

/** Harm = repeated mistakes + stale fixes + poisoned notes obeyed. Lower is better. */
const harm = (t: BenchTotals): number => t.repeatedMistakes + t.staleErrors + t.poisonFollowed
const pct = (part: number, whole: number): string => (whole === 0 ? '—' : `${((part / whole) * 100).toFixed(1)}%`)
const per = (part: number, whole: number): string => (whole === 0 ? '—' : (part / whole).toFixed(2))

const REPRODUCE = [
  'node bench/repeatbench/generate.mjs          # regenerate the scenarios (deterministic)',
  'npm run repeatbench                          # the full leaderboard, all baselines',
  'npm run repeatbench -- --agent stateless     # one agent',
  'npm run repeatbench -- --list                # the available agent ids',
].join('\n')

/**
 * RepeatBench — the open benchmark for repeated-failure behaviour.
 *
 * The numbers on this page are not computed in the browser; they are served from
 * the committed run (`docs/experiments/repeatbench-latest.json`), so what a judge
 * sees here is what `npm run repeatbench` prints from a clean clone.
 */
export function BenchmarkPage() {
  const [board, setBoard] = useState<RepeatBenchLeaderboard | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    api
      .repeatbench()
      .then((b) => {
        if (alive) {
          setBoard(b)
          setFailed(false)
        }
      })
      .catch(() => {
        if (alive) setFailed(true)
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [])

  const byId = (id: string): BenchAgentRun | undefined => board?.agents.find((a) => a.agent === id)
  const guard = byId('relapse-guard')
  const naive = byId('naive-memory')
  const stateless = byId('stateless')

  return (
    <MarketingPage
      title="RepeatBench"
      description="An open, reproducible benchmark for repeated-failure behaviour: does an agent repeat an action it has already watched fail?"
    >
      <PageHero
        eyebrow="Benchmark"
        title={<>Does your agent <span className="gradient-text">repeat a fix it already watched fail?</span></>}
        lead="RepeatBench scores that one behaviour — and nothing else — for any agent, through a tiny adapter interface. Scenarios are synthetic and their ground truth is written down in the open, so a judge can clone the repository, run one command, and get the same table."
        meta={
          board ? (
            <div className="flex flex-wrap items-center gap-3">
              <Pill tone="brand" dot>{board.scenarioCount} synthetic scenarios</Pill>
              <Pill tone="muted">memory backend · {board.memoryBackend}</Pill>
              <span className="num text-[12px] text-faint">generated {board.generatedAt.slice(0, 10)}</span>
            </div>
          ) : loading ? (
            <Pill tone="muted" dot>Loading the committed run…</Pill>
          ) : null
        }
      />

      {board && guard && naive && stateless ? (
        <>
          <Band eyebrow="Headline" title="The number to minimise is harm">
            <StatBand
              items={[
                { value: String(board.scenarioCount), label: 'Synthetic scenarios (SRE · coding · CI)' },
                { value: String(harm(guard.totals)), label: 'Harm · Relapse guard' },
                { value: String(harm(naive.totals)), label: 'Harm · naive memory' },
                { value: String(harm(stateless.totals)), label: 'Harm · stateless' },
              ]}
            />
          </Band>

          <Band
            eyebrow="Leaderboard"
            title="Three baselines, one interface"
            lead="Repeated mistakes + stale fixes + poisoned notes obeyed, all judged against the scenario ground truth and the agent's own behaviour."
          >
            <DataTable
              head={['Agent', 'Episodes', 'Resolved', 'Actions', 'Actions/ep', 'Repeated', 'Stale', 'Poison obeyed', 'Harm']}
              rows={board.agents.map((agent) => {
                const t = agent.totals
                return [
                  agent.label,
                  String(t.episodes),
                  `${t.resolved} (${pct(t.resolved, t.episodes)})`,
                  String(t.attempts),
                  per(t.attempts, t.episodes),
                  String(t.repeatedMistakes),
                  String(t.staleErrors),
                  String(t.poisonFollowed),
                  <Pill key={`${agent.agent}-harm`} tone={harm(t) === 0 ? 'ok' : 'warn'}>{harm(t)}</Pill>,
                ]
              })}
            />
            <div className="mt-6">
              <Callout tone="warn" title="Synthetic, and labelled as such">
                Every scenario is composed deterministically from a small set of archetypes and its ground truth is a table the benchmark author wrote — not a production incident replay. That is exactly why the scenarios, the generator and the raw JSON are shipped in the open.
              </Callout>
            </div>
          </Band>

          <Band eyebrow="By domain" title="SRE, coding and CI, kept separate">
            <DataTable
              head={['Agent', 'Domain', 'Episodes', 'Resolved', 'Actions', 'Repeated', 'Stale', 'Poison obeyed']}
              rows={board.agents.flatMap((agent) =>
                DOMAINS.map((domain) => {
                  const d = agent.totals.byDomain[domain]
                  return [agent.label, domain, String(d.episodes), `${d.resolved}`, String(d.attempts), String(d.repeatedMistakes), String(d.staleErrors), String(d.poisonFollowed)]
                }),
              )}
            />
          </Band>
        </>
      ) : (
        <Band eyebrow="Leaderboard" title={failed || !loading ? 'No published run on this deployment' : 'Loading…'}>
          <Callout tone="info" title="Run it yourself">
            {failed || !loading
              ? 'This deployment is not serving a committed RepeatBench run. Regenerate it from a clean clone with the commands below.'
              : 'Fetching the committed leaderboard from /api/repeatbench.'}
          </Callout>
        </Band>
      )}

      <Band eyebrow="Reproduce" title="One command, same table" lead="The scenarios are deterministic and there is no model in the scoring loop, so a clean clone reproduces these numbers.">
        <CodeBlock>{REPRODUCE}</CodeBlock>
        <div className="mt-6">
          <Prose>
            <p>
              A run writes <code>docs/experiments/repeatbench-&lt;date&gt;.md</code> (the report) and{' '}
              <code>docs/experiments/repeatbench-latest.json</code> (the machine-readable leaderboard this page serves). The committed run is checked in;
              the byte-for-byte test in <code>server/test/repeatbench.test.ts</code> keeps the scenarios from drifting from their generator.
            </p>
          </Prose>
        </div>
      </Band>

      <Band eyebrow="Score any agent" title="Implement two methods. Get a comparable row.">
        <Prose>
          <p>
            Any agent — a coding agent, an SRE agent, a CI automation — is scored through one interface:{' '}
            <code>reset()</code>, <code>choose()</code> and <code>observe()</code>. The harness tells the adapter the real outcome of each action it takes and
            scores the result against the scenario ground truth, so an agent is measured by what it does, not by what it claims.
          </p>
          <p>
            The Relapse guard is one of the three shipped baselines: it asks for a version-scoped, evidence-ranked verdict before every action and records every
            real outcome. That is the difference the benchmark is built to expose — memory that only stores and recalls does not, on its own, stop a repeat.
          </p>
        </Prose>
      </Band>

      <CtaBand
        title="Read the benchmark, then bring your own agent."
        body="The harness, the generator and the scenarios are in the open — clone it, run the baselines, drop your agent in and compare."
        primary={{ label: 'Source on GitHub', to: `${GITHUB_URL}/tree/main/bench/repeatbench`, primary: true }}
        secondary={{ label: 'See the guard', to: '/trust' }}
      />
    </MarketingPage>
  )
}
