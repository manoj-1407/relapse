# Relapse demo guide

## Goal

Show one thing clearly: **the agent makes a different decision because it remembers a previous outcome.**

Do not begin with the technology stack or a tour of every dashboard panel. Start with a familiar operational problem, then show the memory changing the decision.

Live application: https://relapse-k19v.onrender.com

## Suggested 3-minute walkthrough

### 0:00–0:20 — Set up the problem

Say:

> Imagine you're on call. A database connection pool is exhausted. You try a fix, it fails, and the incident is closed. A few weeks later, the same failure happens again. Most tools can show you an old incident. The harder part is making sure the next decision actually changes because of it.

Show the landing page and move to the operator console.

### 0:20–0:50 — Establish the baseline

Open the **The v2 migration** scenario and run the comparison.

Say:

> Relapse runs the same incident timeline twice. The first agent is stateless: it has no incident memory. The second uses Hindsight. We can compare their decisions and outcomes instead of relying on a vague claim that memory makes an agent smarter.

Point to the stateless and memory-backed comparison.

### 0:50–1:30 — Show memory changing a decision

Select an early repeated incident and inspect its decision trace.

Say:

> On the first occurrence, there is no matching experience, so the agent has to choose from its available actions. The simulated outcome is retained. When the same signature and version return, the previous failed action appears in the banned set. It is no longer a valid choice. This is the important part: memory changes the action policy, not just the wording of the prompt.

Show the banned/proven/stale/transfer evidence in the decision panel.

### 1:30–2:10 — Show version awareness and transfer

Move to the v2 portion of the scenario, then to the other services that encounter the same signature.

Say:

> A fix that worked on v1 is not automatically trusted on v2. Relapse marks it stale. When another service encounters the same signature on the same version, it can reuse a proven action from the shared memory. This is how one service's experience can help another.

Show the stale and transfer indicators.

### 2:10–2:35 — Show Hindsight directly

Open the memory graph or on-call journal.

Say:

> Hindsight is doing the long-term memory work here. Relapse uses retain for outcomes and postmortem notes, recall before decisions, and reflect to summarize what the system has learned. The memory is part of the decision loop.

### 2:35–3:00 — Close with the boundary

Say:

> Relapse is a controlled demonstration of memory-backed incident reasoning. It currently simulates incident outcomes; it does not change live infrastructure. The result we wanted to prove is simple: an agent should not repeat a known failure just because a new prompt started.

## Suggested screen-recording checklist

- Use the live demo or a clean local run.
- Start on the landing page, then move directly to the incident simulator.
- Run the same scenario for both agents.
- Pause on one banned action and one proven or transferred action.
- Show the version change and stale evidence.
- Show the Hindsight-backed memory view.
- Keep the browser zoom and text large enough to read.
- Avoid exposing API keys, environment variables, private dashboards, or personal information.
- Do not describe simulated remediation as a real production infrastructure change.

## Optional local run

```bash
npm ci
RELAPSE_OFFLINE=1 npm run dev
```

Open http://localhost:5173. Offline mode is deterministic and useful for a repeatable recording. To demonstrate the live Hindsight integration, configure provider credentials as described in the main README and confirm `/api/config` reports `memoryMode: "hindsight"`.

## One-line takeaway

**Relapse doesn't just remember the last incident. It uses the outcome to change what it will do next.**
