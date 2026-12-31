# Relapse
### An incident-response agent that remembers what failed — and refuses to repeat it.

[Live demo](https://relapse-k19v.onrender.com) · [Source code](https://github.com/manoj-1407/relapse) · [Hindsight](https://github.com/vectorize-io/hindsight)

Relapse is a memory-backed SRE (Site Reliability Engineering) agent. It helps an on-call engineer reason through recurring service incidents by remembering which fixes worked, which failed, and which software version they were tested on.

Most incident assistants can retrieve a runbook or summarize an alert. Relapse focuses on a harder question:

**When the same failure happens again, how should an agent's previous experience change its next decision?**

It uses [Hindsight](https://hindsight.vectorize.io/) as long-term agent memory. The memory is not just extra context for a prompt: it changes the set of actions the agent is allowed to consider, enables verified fixes to be reused without another model call, and lets relevant experience move between services.

> **In one sentence:** Relapse turns incident history into decision policy: remember failed fixes, reuse version-matched successes, treat old successes as stale after a version change, and escalate when the evidence says not to keep guessing.

---

## See the difference

Imagine a database connection pool is exhausted.

1. **First occurrence:** Relapse has no relevant history. It considers a remediation, such as restarting pods. In the simulated environment, that action fails.
2. **Learn:** The outcome is retained in Hindsight with its service, failure signature, version, action, and result.
3. **Same incident again:** Relapse recalls the failed action and removes it from the candidate set. It cannot simply recommend the same known-bad fix again.
4. **A successful fix is learned:** Once an action works on that exact version, a later matching incident can reuse it directly. No LLM call is needed for that decision.
5. **The platform changes:** A fix proven on v1 is treated as stale on v2. Relapse does not assume yesterday's success is still safe.
6. **Another service sees the same failure:** A proven action for the same failure signature and version can be transferred across services.
7. **Evidence runs out:** After repeated failures, or if memory cannot be reached, Relapse escalates instead of acting blindly.

The important difference is not that the agent can *recall* an old incident. It is that the recalled outcome changes what the agent does next.

## Why this is different from a typical incident chatbot

Incident response platforms, AIOps products, runbook automation, and AI copilots already exist. Relapse does not claim to have invented incident management or automated remediation.

Its narrower contribution is a specific memory-to-policy loop:

| Common approach | Relapse |
| --- | --- |
| Retrieves a runbook or similar incident | Recalls outcomes and postmortem knowledge from previous incidents |
| Adds retrieved text to the prompt | Converts evidence into explicit **banned**, **proven**, **stale**, and **transfer** action sets |
| May suggest a fix that failed last time | Excludes a known failed action for the same failure signature and version |
| Treats a previously successful fix as generally reusable | Checks the service version; an old success can become stale |
| Learns only within the current service or conversation | Can transfer a proven fix to another service with the same signature and version |
| Calls the model for every decision | Reuses a proven action with zero model tokens |
| Keeps generating suggestions when uncertain | Escalates after the strike limit or when memory is unavailable |

This is a focused engineering approach, not a claim that every other product lacks these features. The differentiator to evaluate is the **policy effect of persistent, version-aware memory**, demonstrated against a stateless baseline on the same incident timeline.

## How the system works

```text
Incident arrives
  service + failure signature + running version
                 |
                 v
       Hindsight recall
  past outcomes + human postmortems
                 |
                 v
        Evidence evaluation
  same-version failure  -> BANNED
  same-version success  -> PROVEN
  other-version success -> STALE
  other-service success -> TRANSFER
                 |
                 v
          Decision policy
  proven action?  -> reuse, no LLM call
  transferred fix? -> reuse with lower confidence
  otherwise       -> ask LLM with banned/stale evidence
  too many failures or memory unavailable -> escalate
                 |
                 v
       Verify simulated outcome
                 |
                 v
       Hindsight retain + ledger
                 |
                 └──────── next incident learns from it
```

The agent is not given the simulator's ground-truth answer when choosing an action. The scenario engine uses ground truth to score the chosen action; the memory receives the observed result of that action. This keeps the learning loop separate from the evaluator.

## Hindsight is the core, not a bolt-on

Relapse uses the four Hindsight primitives in the decision lifecycle:

| Primitive | Implementation | Role |
| --- | --- | --- |
| `createBank` | `HindsightMemory.ensureBank()` | Creates the named memory bank and gives it an SRE-oriented background and disposition. |
| `retain` | `Relapse.record()` and `Relapse.teach()` | Stores incident outcomes and human-written postmortem notes with structured tags and metadata. |
| `recall` | `Relapse.decide()` | Retrieves relevant outcomes and notes before the next decision. The results feed the policy sets and LLM context. |
| `reflect` | `Relapse.lessons()` | Asks Hindsight to summarize patterns in what has worked and failed across versions. |

An outcome is retained with metadata including the service, failure signature, version, action, outcome, and timestamp. Tags separate outcome memories from postmortem notes and make targeted recall possible.

### The decision policy

- **Banned:** an action that failed for this signature on the current version. It is removed from the model's allowed choices.
- **Proven:** an action that worked for this signature on the current version. It is reused directly, with no model call.
- **Stale:** an action that worked on a different version. It is not treated as a current-version proof.
- **Transfer:** an action proven on the same signature and version by another service. It can be reused as cross-service knowledge.
- **Escalate:** when the failure history reaches the strike threshold, no valid action remains, or memory is unavailable.

This is the central design decision: **memory constrains and shortens the decision path; it does not merely make the prompt longer.**

### Why both Hindsight and an exact ledger?

Hindsight provides semantic memory and reflection. Relapse also has an exact outcome ledger for policy checks. PostgreSQL support is implemented for durable incident, decision, outcome, audit, outbox, and session records, with restricted-role and migration separation. PostgreSQL is optional and disabled until explicitly configured. The in-process ledger is a fast mirror, not durable storage.

The current hosted demo should not be mistaken for a fully provisioned PostgreSQL deployment. Without PostgreSQL activation, exact local ledger state is process-local; Hindsight remains the persistent memory layer when configured. See [PostgreSQL rollout](docs/postgres-rollout.md) and [data integrity notes](docs/data-integrity.md).

### The memory trust surface

Relapse uses more of Hindsight than retain, recall, and reflect. It also reads consolidated **observations** (beliefs Hindsight builds from raw facts, each carrying a proof count), registers hard **directives** that are injected into every reflection, and publishes **mental models** — living runbooks that Hindsight keeps current after each consolidation. These deeper primitives are surfaced through an operator-only trust surface:

| Route | Purpose |
| --- | --- |
| `GET /api/trust` | Returns the invariants, directives, mental models, and consolidated observations behind the current memory. |
| `POST /api/directives` | Registers a hard rule (a Hindsight directive) that every reflection must obey. |
| `POST /api/mental-models` | Publishes a living runbook for a service (and optional failure signature) as a Hindsight mental model. |
| `POST /api/redteam` | Runs a live memory-poisoning attack and returns the defence report. |

### Evidence over assertion

Memory is not trusted uniformly. Relapse enforces an explicit trust order — **verified outcomes outrank consolidated observations, which outrank assertions** — so an action can be banned or promoted **only** by a verified outcome on a service version. An operator postmortem note is an assertion: it informs the decision but can never ban or promote an action on its own. Every memory-backed decision carries an integrity report showing which note claims were quarantined and which bans came from evidence.

`POST /api/redteam` proves this. It writes a poisoned note that slanders a fix which actually works, then shows that the decision is unchanged, the note is refused, and a note-trusting agent would have switched to the attacker's decoy and failed. See [Why Relapse is different](docs/DIFFERENTIATION.md) for the trust tiers and the threat model.

## What you can explore in the demo

**Live application:** https://relapse-k19v.onrender.com

The operator console is designed to make memory visible rather than hide it behind a chat transcript:

- **Incident simulator:** run the same incident timeline through stateless and memory-backed agents.
- **Decision trace:** inspect why an action was selected and which actions were banned, proven, stale, or transferred.
- **Memory graph:** explore relationships between services, failure signatures, actions, and outcomes.
- **Metrics board:** compare resolution, simulated MTTR, repeated mistakes, escalations, and memory hits.
- **On-call journal:** teach the agent a postmortem note and inspect Hindsight's reflected lessons.
- **Streaming stages:** follow the incident decision path as it runs.

The scenarios use realistic synthetic service incidents. The application currently demonstrates and scores remediation decisions in a controlled simulation; it does **not** connect to a customer's observability stack, change live infrastructure, or execute production remediation commands.

For a focused walkthrough, see [the demo guide](docs/DEMO_GUIDE.md).

## Real-world examples: recurring checkout failure and payment duplicate charges

Two runnable services show the complete operational loop with **real PostgreSQL failures** in isolated environments:

```bash
npm run demo:checkout   # e-commerce checkout: connection pool exhaustion
npm run demo:payment    # payments-gateway: duplicate charges after a processor timeout
```

Both use the shipped SDK for Agent Guard and the HMAC-signed generic ingest webhook for the incident. On the first occurrence, a restart clears the symptom briefly and the failure returns. The verified failed outcome is recorded, so Agent Guard blocks the restart on recurrence. The worker finds the real cause in PostgreSQL, verifies the fixed build, and reuses the proven fix on the next incident. A stateless baseline (restart first, no memory) runs the same three incidents for comparison.

- [Checkout use case, measured results and boundaries](docs/REAL_WORLD_DEMO.md) and [runnable example](examples/checkout-api/README.md)
- [Payment use case and measured results](docs/PAYMENT_IDEMPOTENCY_DEMO.md) and [runnable example](examples/payment-idempotency/README.md)
- [Integration guide for an existing engineering team](docs/INTEGRATION_GUIDE.md)

The operator console has a **Real incidents** tab that replays both saved experiments as a labelled recorded walkthrough. It reads `GET /api/experiments/checkout` and `GET /api/experiments/payment`; it makes no live calls.

These are controlled real reproductions and product demonstrations. They are not customer adoption, live monitoring connections, or infrastructure remediation by Relapse.

## Scenarios

The repository includes two repeatable incident timelines:

- **The v2 migration:** recurring database pool exhaustion, a software-version change, and cross-service transfer to payments and inventory services.
- **A week of on-call:** multiple failure signatures across services, repeated incidents, and a later service-version change.

Each scenario is run twice against the same timeline: once without memory and once with Hindsight memory. The stateless run is the baseline; the memory-backed run can use what it learned earlier in that timeline.

## Run locally

Requirements: Node.js 20 or later and npm.

```bash
git clone https://github.com/manoj-1407/relapse.git
cd relapse
npm ci
npm run dev
```

Open the Vite frontend at http://localhost:5173. The API runs at http://localhost:8787.

### Offline mode

The project includes a deterministic offline memory backend and a heuristic LLM fallback so the main experience can be explored without provider credentials:

```bash
RELAPSE_OFFLINE=1 npm run dev
```

This mode is useful for repeatable demos and tests. It is not a substitute for evaluating the live Hindsight and LLM integrations.

### Live Hindsight and model providers

Copy the example environment file and add the credentials for the providers you want to use:

```bash
cp .env.example .env
npm run dev
```

Configure `HINDSIGHT_API_KEY` for Hindsight Cloud and a supported model provider through the variables documented in [.env.example](.env.example). The application can use an OpenAI-compatible provider or the Gemini configuration. Never commit real keys.

The API's `/api/config` endpoint reports whether the current process is using Hindsight or offline memory.

## Verification

```bash
npm run typecheck
npm test
npm run test:e2e
npm run smoke
npm run benchmark
npm audit --audit-level=low
```

PostgreSQL integration tests require dedicated test database URLs:

```bash
npm run test:postgres
```

The GitHub Actions workflow runs dependency installation, typechecking, unit/API tests, audit, build, Playwright E2E, smoke checks, benchmark, and PostgreSQL schema/RLS integration checks. The benchmark is deterministic and uses the offline engine; it is a regression comparison, not a production load test. See [benchmark methodology](docs/benchmarking.md).

## Architecture

| Area | Responsibility |
| --- | --- |
| `server/src/agent.ts` | Recall, classify evidence, choose or reuse an action, escalate, retain outcomes, teach notes, and reflect on lessons |
| `server/src/memory.ts` | Hindsight and offline memory adapters |
| `server/src/ledger.ts` | In-process exact outcome mirror |
| `server/src/database.ts` | Optional PostgreSQL persistence and exact-history queries |
| `server/src/engine.ts` | Runs and scores stateless and memory-backed scenario timelines |
| `server/src/catalog.ts` | Synthetic services, failure signatures, allowed actions, and evaluator truth |
| `server/src/server.ts` | Fastify API and server-sent event streams |
| `web/src/components/console/` | Simulator, decision traces, metrics, memory graph, and lessons UI |

### Stack

- **Backend:** Node.js, TypeScript, Fastify
- **Frontend:** React, Vite, Tailwind CSS, d3-force
- **Agent/model:** OpenAI-compatible SDK and Gemini provider configuration
- **Memory:** Hindsight by Vectorize
- **Persistence:** optional PostgreSQL with row-level security and restricted runtime role
- **Testing:** Vitest, Playwright, smoke tests, reproducible benchmark

## Public demo and operator access

The public deployment exposes a read-only product walkthrough and a rate-limited scenario lab. Scenario runs use isolated, per-run memory banks. Interactive incident execution, postmortem teaching, memory inspection, session history, reflection, and reset require the operator session. The initial login is a single operator account provisioned through Render environment secrets; there is no public registration.

See [Security and operator access](docs/SECURITY.md) for the session model, deployment variables, and remaining hardening requirements.

## Current scope and limitations

Relapse is a working hackathon build and a controlled demonstration of memory-backed incident reasoning. It is not yet a production SRE automation platform.

- The main product surfaces (scenarios, Incident lab, Watch Story) use simulated incident inputs and outcomes. The checkout demo at `examples/checkout-api` reproduces a real PostgreSQL connection leak in an isolated local service, but no live Prometheus, Grafana, Datadog, PagerDuty, Kubernetes, or cloud control-plane integration is connected.
- The hosted deployment is not a multi-tenant SaaS service. The operator login is single-account; it does not provide per-user workspaces or tenant isolation.
- Rate limits are process-local and are not distributed across multiple instances.
- PostgreSQL persistence is implemented and tested, but is not enabled in the hosted deployment by default.
- The agent recommends and evaluates actions in the simulator; it does not execute changes against real infrastructure.
- Production deployment would require authenticated users, tenant isolation, live telemetry adapters, approval controls, operational integrations, and a separately validated deployment model.

These boundaries are deliberate: the demo proves the memory and decision-policy idea without pretending that a simulated remediation is a real production change.

## What is real and what is simulated, per feature

The project labels offline and live behaviour explicitly. This table is the honest
map: what each surface does with credentials and configuration, and what it falls
back to without them.

| Feature | Real | Simulated / offline fallback |
| --- | --- | --- |
| Incident inputs and remediation outcomes | — | Synthetic catalog plus an evaluator; no live Prometheus, Grafana, Datadog, PagerDuty, Kubernetes, or cloud control plane |
| Hindsight memory (`retain`/`recall`/`reflect`) | Hindsight Cloud when `HINDSIGHT_API_KEY` is set | Deterministic offline memory adapter (`RELAPSE_OFFLINE=1`) |
| Decision model | OpenAI-compatible or Gemini provider when configured | Heuristic fallback; a proven fix is reused with no model call |
| PostgreSQL persistence | Real schema, row-level security, migrations, and integration tests | Disabled unless configured; the in-process ledger is a fast mirror, not durable storage |
| Agent Guard (`POST /api/guard`) | Real, deterministic verdict computed over retained evidence | — |
| MCP server and TypeScript SDK | Real tools over the same guard contract | — |
| Memory firewall (`POST /api/firewall/scan`) | Real heuristic classifier, pure and deterministic (no model, no I/O) | — |
| Policy as code and approvals | Real `relapse.policy.yaml` validated with Zod, plus a human approval queue | — |
| Memory lifecycle | Real freshness, contradiction, and provenance computed over the ledger | — |
| Counterfactual replay | Real parse, redact, and report over a user-supplied CSV/JSON history | Bundled sample dataset when nothing is uploaded (report is labelled with its source) |
| Coding-agent demo (`npm run demo:coding`) | Real test-command runs in temporary repositories with live keys | Replays a committed recorded run, clearly labelled "recorded" |
| RepeatBench (`npm run repeatbench`) | Real agent harness, adapters, and scoring | Synthetic scenarios scored on the deterministic offline engine |
| Weekly digest and service scorecard | Real counts over the retained ledger plus the committed RepeatBench total | Slack post is a dry run (returns the exact text) until `RELAPSE_SLACK_WEBHOOK` is set |
| Voice notes | Real Web Speech API where the browser supports it; the transcript is still redacted and stored as an assertion | Clear fallback message when the browser exposes no speech recognition |
| Real-world checkout demo (`npm run demo:checkout`) | Real PostgreSQL, real connection pool and real connection leak in an isolated local checkout service; remediation runs only against that local service; works against the live Hindsight deployment | Alert arrives through the generic ingest webhook; no customer monitoring stack; no real customer has used it |

## Project documentation

- [Why Relapse is different](docs/DIFFERENTIATION.md)
- [Agent Guard reference](docs/GUARD.md)
- [Business narrative](docs/BUSINESS.md)
- [Real-world use case: checkout connection exhaustion](docs/REAL_WORLD_DEMO.md)
- [Integrations (stub)](docs/INTEGRATIONS.md)
- [Demo walkthrough and narration](docs/DEMO_GUIDE.md)
- [Benchmark methodology](docs/benchmarking.md)
- [Load test and runbook](docs/RUNBOOK.md)
- [Band](docs/BAND.md)
- [Data integrity](docs/data-integrity.md)
- [PostgreSQL rollout](docs/postgres-rollout.md)

## Built for AI Agents That Learn Using Hindsight

Relapse uses [Hindsight](https://github.com/vectorize-io/hindsight), the [Hindsight documentation](https://hindsight.vectorize.io/), and [Vectorize's explanation of agent memory](https://vectorize.io/what-is-agent-memory).

The project is built around one testable idea: **an agent should not merely remember what happened; its next decision should be different because of what happened.**

---

## Built with Hindsight, Gemini and Band

Relapse is built on three sponsor and ecosystem layers, each doing the one job it is best at:

| Layer | Role in Relapse |
| --- | --- |
| **Hindsight** (Vectorize) | Long-term agent memory — `retain`, `recall`, `reflect`, `observations`, `directives`, `mentalModels`. This is the core of the product, not a bolt-on. |
| **Gemini** (OpenAI-compatible endpoint) | The decision model that picks an action from the set memory allows. Used only when no proven fix can be reused directly. |
| **Band** (band.ai) | The communication layer between the coding agents that built Relapse, and the room where **any agent can ask Relapse what not to do** over its MCP server. |

Relapse exposes itself as an **MCP server**, so a Band agent (or any MCP client) can call `guard_action`, `recommend_action`, `explain_verdict`, and `record_outcome` directly from a room. See [Band](docs/BAND.md) for how the build was coordinated and how that call works.

