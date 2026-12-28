# Relapse — business narrative

This document is the startup case for Relapse, written to sit next to the code.
It follows the rule at the top of `WORK_ORDER.md`: **no fabricated results.** Every
number that is a measured result of this repository lives in `docs/experiments/`
and is reproducible; every claim about a market is marked
**_(verify before quoting)_** and must be checked against a primary source before
it appears in a deck, a README or a pitch.

## One line

Relapse is scar tissue for AI agents: it remembers which actions failed, on which
version, with proof, and blocks them before they run again.

## The customer

Teams that run **agents which take actions** rather than agents which only talk:

- **Coding agents** that propose and apply patches in a loop.
- **SRE / on-call agents** that remediate production incidents.
- **CI automations** that retry builds and re-apply fixes.

The nearer-term buyer is whoever already pays for agent inference and feels the
cost of a bad loop.

## The pain

Agents repeat failed actions. A loop that re-runs a fix that already failed burns
tokens and wall-clock time, and when the agent is wired into anything real it can
burn production too. The cost is not a missing fact — the outcome is usually
*somewhere* in a log or a postmortem. The cost is that the outcome is not
**enforceable**: nothing stops the next agent run from trying the same thing.

Two supporting observations, both **_(verify before quoting)_**:

- Agent inference is metered, so repeated work has a direct dollar cost.
- Incident remediation is version-sensitive: a fix that worked before a deploy is
  not automatically safe after it.

## The wedge and the business model

| Layer | What it is | Model |
| --- | --- | --- |
| **Guard (open core)** | The `POST /api/guard` contract, the MCP server and the TypeScript SDK. Agent-agnostic: any agent calls one endpoint. | Free and open source. This is the adoption wedge. |
| **Hosted team memory (paid)** | A shared bank, team policy, the human approval queue, the audit trail, and the replay/digest reports. | Paid, per team. |

Pricing idea **_(verify before quoting)_**: charge per agent or per service per
month, and keep a free tier for solo use. The unit is the thing that consumes the
guard (an agent, or a service under management), because that is what scales with
the value.

## Why Hindsight

Relapse makes every guarded action a Hindsight `retain`/`recall`. That is not a
bolt-on: memory is the mechanism by which an outcome becomes a constraint. It
also means the product grows the sponsor's usage, and it gives a natural
distribution artifact — a **bank template and cookbook** that any Hindsight user
can adopt without running Relapse's UI. See the Hindsight usage in
[the README](../README.md#hindsight-is-the-core-not-a-bolt-on).

## The moat

- **Policy semantics** — the enforced negative memory with version-aware expiry
  and evidence ranking. This is the part that is hard to bolt on later.
- **The benchmark** — RepeatBench turns "does this help?" into a reproducible
  number rather than a claim. See
  [docs/experiments/repeatbench-2026-12-27.md](experiments/repeatbench-2026-12-27.md).
- **Integrations** — Slack and GitHub are where the alert and the CI failure
  already live; being present there is stickiness.
- **Accumulated outcome data** — each team's retained outcomes make the guard
  more useful for that team over time.

## Honest risks

- **Platforms can copy it.** A memory layer or an incident platform could add an
  enforceable layer. The narrow claim — *enforced* negative memory with
  version-aware expiry — is defensible on speed and semantics, not on being the
  only one with incidents.
- **Value depends on action volume.** If a team's agent rarely repeats an action,
  there is little to save. The value is proportional to how often the agent acts.
- **LLM cost.** Relapse reduces model calls because a proven fix can be reused
  without one, but it does not remove the model; the cost story must be measured
  per deployment, not assumed.
- **No customer validation yet.** The product is a working hackathon build. The
  next step is interviews, not more features.

## Five teams to interview (targets, not endorsements)

These are the *types* of team to talk to first. They are unverified targets, not
customers:

1. A platform/SRE team running an internal on-call copilot.
2. An engineering team shipping a coding agent into their own CI.
3. A team with a large, messy incident-pager history (PagerDuty/incident.io).
4. A team running many CI pipelines where flaky-fix retries are common.
5. A solo developer or small team already using an agent for routine ops.

## What is measured today (so the pitch stays honest)

- **RepeatBench** — the measured baseline-vs-guard delta on repeated mistakes,
  stale-belief errors and poisoned-note susceptibility. Committed, reproducible.
- **Counterfactual replay** — blocked matching failures and engineer-hours saved
  from a *user-supplied* incident history, with every assumption editable.
- **Coding-agent demo** — real attempts-to-green with and without the guard, on
  real test commands in temporary repositories.
- **Weekly digest / scorecard** — per-service counters over the retained ledger.

Anything not backed by one of these is marked **_(verify before quoting)_**.
