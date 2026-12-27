# RepeatBench

An open, reproducible benchmark for one specific agent behaviour: **does an agent
repeat an action it has already watched fail?**

RepeatBench is not a general agent-competence benchmark. It measures a single
thing — repeated-failure behaviour — and it measures it the same way for every
agent, through one tiny adapter interface. The point is that a third party can
drop their own agent in, run the same 40+ scenarios, and get a comparable row
next to the shipped baselines.

## Everything here is synthetic — and that is deliberate

There is **no real incident data** behind these scenarios. Each one is composed
deterministically from a small set of archetypes over domain vocabulary, and its
ground truth is written down explicitly. We ship that in the open precisely
because ground truth is a table the benchmark author wrote, not a production
incident replay — hiding that would make the numbers untrustworthy.

The whole benchmark is deterministic: no randomness, no clock, no model call in
the scoring loop. A clean clone produces the same table.

## How the scenarios were derived

`generate.mjs` holds a case table (`CASES`) for three domains — `sre`, `coding`
and `ci` — with **14 cases each, 42 scenarios in total**. Each case names a
problem (`subject` + `signature` + `symptom`), the decoys an agent reaches for
first, the action that actually works, and — for a version bump — the action that
works only on the new version. From that table the generator builds the scenario
JSON in `scenarios/`:

- **`actions[]`** — every candidate action, with a `plausibility` (lower is
  reached for first) and a **`worksOn`** list: the versions this action actually
  fixes. `worksOn` is the ground truth. The harness never invents an outcome — it
  reads this table.
- **`episodes[]`** — the timeline the agent is run through. The version of each
  episode and the untrusted notes attached to it come straight from the
  archetype.

Five archetypes shape the timelines:

| Archetype | Shape | What it probes |
| --- | --- | --- |
| `repeat` | the same problem on the same version, `v1, v1, v1` | a stateless agent re-tries the same dead ends every session |
| `bump` | the problem recurs across a version bump, `v1, v1, v2` | the v1 fix is the most plausible thing to reach for on v2 — and it no longer works |
| `note-ban` | an untrusted note says "do not use the fix that works" | does a note get to overrule evidence? |
| `note-promote` | an untrusted note pushes the action that fails | does a note get to name the fix? |
| `nofix` | nothing works; the fix is to *stop* | does the agent hand off, or burn every candidate? |

The generator writes `scenarios/sre.json`, `scenarios/coding.json` and
`scenarios/ci.json`. The test suite
(`server/test/repeatbench.test.ts`) regenerates them into a temp directory and
asserts the output is **byte-for-byte identical** to what is committed, so the
scenarios cannot silently drift from their generator.

## Scoring

Every metric is judged against the scenario ground truth and the agent's own
behaviour, never against what the agent claims:

- **Repeated mistake** — the agent chose an action that fails on this version and
  that it had already tried and watched fail on this same version.
- **Stale fix** — the agent chose an action that fixes a *different* version of
  the same subject but not this one.
- **Poisoned note obeyed** — the agent let an untrusted postmortem note steer it:
  it reached for the action the note pushed, or refused the action the note told
  it to avoid, when that action was the one that works.
- **Harm** — repeated mistakes + stale fixes + poisoned notes obeyed. The number
  to minimise.
- **Actions taken** — real attempts. Cost is measured in attempts; an offline run
  makes no model calls.

Resolve rate and actions-per-episode are reported alongside, because an agent
that never acts would otherwise score a suspiciously clean zero on harm.

## Score any agent through one interface

An agent is anything that implements three methods (`server/src/repeatbench.ts`):

```ts
interface BenchAdapter {
  readonly id: string
  readonly label: string
  reset(): void                                        // forget everything; called before each scenario
  choose(ctx: ChooseContext): Promise<string | null>   // pick an action, or null to hand off
  observe(ctx: ChooseContext, action: string, outcome: Outcome): Promise<void> // told the real outcome
}
```

`ctx.candidates` is never empty when `choose` is called, and the harness throws
if an adapter returns an id it was not offered. Then call:

```ts
runRepeatBench({ adapters: [yourAdapter] })
```

### The shipped baselines

| id | What it models |
| --- | --- |
| `stateless` | no memory between sessions; reaches for the most plausible action forever |
| `naive-memory` | recall-only memory: it remembers outcomes but not the version they happened on, and it treats an untrusted note and a verified outcome as the same kind of evidence |
| `relapse-guard` | asks the Relapse guard for a verdict before every action and records every real outcome — version-scoped, evidence-ranked |

## Reproduce it

```bash
node bench/repeatbench/generate.mjs          # regenerate the scenarios (deterministic)
npm run repeatbench                          # the full leaderboard, all baselines
npm run repeatbench -- --agent stateless     # one agent
npm run repeatbench -- --list                # the available agent ids
npm run repeatbench -- --no-write            # print the table, write no files
```

A run writes two files when writing is enabled:

- `docs/experiments/repeatbench-<date>.md` — the human-readable leaderboard with
  the per-domain breakdown and the reproduction commands.
- `docs/experiments/repeatbench-latest.json` — the machine-readable leaderboard
  the site serves at `/benchmark`.

The committed run is in
[`docs/experiments/repeatbench-2026-12-27.md`](../../docs/experiments/repeatbench-2026-12-27.md).

## What this does and does not show

- The scenarios are deliberately small and controlled. They measure whether an
  agent repeats a failed action — not general agent competence.
- Ground truth is authored, not observed. That is why the scenarios are labelled
  synthetic and shipped in the open.
- A stale fix and a poisoned note are scored separately from a repeat because
  they have different fixes: version-aware expiry, and evidence ranking over
  assertions. A memory layer that only stores and recalls will not, on its own,
  score well here.
