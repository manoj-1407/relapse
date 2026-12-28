# Judge Q&A and rehearsal guide

Rehearsal notes for **Relapse** — a memory-backed SRE agent built on [Hindsight](https://hindsight.vectorize.io/).
Built for *Hack with Hyderabad 4.0* (Devnovate). This document is written to be rehearsed from, not to be read aloud verbatim.

Everything below is grounded in the repository. Where a number would be a guess, it is left as a method instead of a metric.

---

## 30-second pitch

> Relapse is an on-call agent that remembers what failed. When the same incident happens again, its previous experience changes what it is *allowed* to do next: actions that failed on this service version are banned, actions that worked are reused with no model call, old successes become stale after a version change, and a fix proven elsewhere transfers in. Its memory is Hindsight. The novel part: a ban can only come from a **verified outcome** — a human postmortem note can inform a decision but can never ban or promote an action. There is a live memory-poisoning attack that tries to abuse this, and the agent deflects it on stage.

## 2-minute pitch

> Incident response already has runbook retrieval, alert summarization, and AIOps. Relapse does not claim to invent any of that. It attacks a narrower question: **when the same failure returns, how should an agent's past experience change its next decision?**
>
> Relapse runs an incident through two agents on the same timeline. The stateless one reaches for the generic "have you tried restarting?" fix every time. The memory agent recalls prior outcomes from **Hindsight** and turns them into an explicit policy: `banned`, `proven`, `stale`, and `transfer` action sets. A known-bad fix for this signature and version is removed from the model's allowed choices. A proven fix is reused directly — zero model tokens, no LLM call. A fix that worked on an older version is treated as *stale*, not as proof. A fix proven on the same signature and version by another service can transfer across services.
>
> Relapse uses more than retain/recall. It leans on Hindsight's **observations** (consolidated beliefs, each carrying a proof count), **directives** (hard rules injected into reflection), and **mental models** (a living runbook it republishes as the memory consolidates). The operator console makes all of it visible: decision traces, the memory graph, and a journal.
>
> The sharper finding is what memory should be trusted for. A postmortem note is an **assertion**, never evidence. Relapse keeps a strict trust order — **verified outcome > consolidated observation > assertion** — so bans and promotions come only from verified outcomes. We prove it with a **live memory-poisoning red-team**: an attacker writes anything they like into the notes box, slandering a fix that actually works. The agent refuses the ban, keeps the verified fix, resolves the incident, and shows what a note-trusting agent would have done instead: switched to the attacker's decoy and failed.
>
> The stack is Node/TypeScript/Fastify, React 19 + Vite + Tailwind v4, optional PostgreSQL with row-level security, and a public demo mode with per-visitor sandboxes. A deterministic offline memory backend lets the whole thing run — and be tested — with zero API keys.

---

## Answers by audience

### Developers

**How does the decision policy actually work?**
`Relapse.decide()` (`server/src/agent.ts`) builds an allowlist of plausible actions for the incident's failure signature, then recalls prior outcomes for that signature from memory. It merges semantic recall with an exact in-process ledger, reduces both to the latest outcome per `action::version`, and classifies them by version (`judge()`):

- **banned** — latest outcome on the *current* version was `failed`.
- **proven** — latest outcome on the *current* version was `worked`.
- **stale** — `worked` on a different version.
- **transfer** — `proven` for the same signature+version by *another* service.

Then it decides in a fixed order: reuse a proven fix (no model call) → reuse a transferred fix → escalate if the strike limit is hit or every permitted action is banned → otherwise ask the model, armed with the banned and stale evidence. An action needs to have failed on the current version (or on this signature+version elsewhere) to be banned.

**Why Hindsight instead of a vector DB or plain RAG?**
A vector store gives you nearest-neighbour text. Relapse needs a *memory lifecycle*: retain structured outcomes, recall with tag scoping, and — crucially — **consolidate** raw facts into beliefs (observations with proof counts), enforce **directives** on reflection, and maintain **mental models** that refresh as memory changes. Hindsight gives us all three layers, plus graph and temporal retrieval. The policy could be built on a vector DB, but we would be re-implementing consolidation, scoping, and directives ourselves, worse. See `HindsightMemory.ensureBank()` for the bank mission and the four feature flags we rely on (observations, graph retrieval, temporal retrieval, reranking).

**What happens when memory is down?**
It fails closed. If recall or the durable outcome read throws, `decide()` returns `action: 'escalate'` with `source: 'policy'` and a `guard` trace step — the agent refuses to act blind. (If PostgreSQL exact history is configured and ready, it can continue on that instead of the semantic recall, which is logged.) There is also a bounded-read safety limit: if the outcome history for one signature reaches 10,000 records, the agent refuses to decide from a potentially incomplete history rather than silently guessing.

**How is version-awareness handled?**
Every retained outcome carries service, signature, **version**, action, and result. `judge()` scopes `banned`/`proven` strictly to the incident's version; a success on any other version becomes `stale`. The latest outcome on a version wins, so a v1 success that later fails on v1 becomes a ban. This is why "it worked yesterday" is not treated as proof today.

**How do you stop the model from hallucinating an action?**
Two ways. First, the model never sees a banned action — banned IDs are excluded from the allowlist handed to the prompt. Second, the model's reply is **validated before it is accepted**: `chooseAction()` (`server/src/llm.ts`) rejects an unknown action, a banned action, or a self-invented `escalate`, and moves on. If no provider answers cleanly, it falls back to a deterministic heuristic (`offlineChoose`) that walks the allowlist in the signature's most-specific-first order. The model can only ever pick from the map we gave it.

**What about latency and cost?**
The cheap path is the whole point: a proven fix is reused with **zero model tokens and no model call**. The model is only invoked when nothing is proven *or* transferable. The interactive reflection endpoint (`/api/lessons`) is bounded by a 12-second limit and returns HTTP 504 on timeout instead of hanging. The LLM client uses a 20-second timeout with a single retry and a fallback model. So the expensive path is bounded, and the common learned path is free.

**How is it tested?**
A Vitest suite under `server/test/` covers the judge/policy (`agent.test.ts`), the red-team defence (`redteam.test.ts`), the engine and metrics, the memory adapter, the ledger, the graph, the HTTP surface, config, and the public-demo sandbox. The red-team unit test asserts the exact guarantee: after a note tries to ban a verified fix, the decision is **unchanged**, the note is **quarantined**, and the gullible alternative **fails**. Beyond unit tests: a Playwright E2E spec, a forced-offline smoke script that boots the real API and asserts the memory agent resolves more incidents with zero repeated mistakes, a deterministic benchmark, and optional PostgreSQL schema/RLS integration tests. The **offline deterministic memory backend** (`OfflineMemory`) mirrors the Hindsight surface — retain/recall/reflect/observations/directives/mental models — so all of this runs with no keys and never flakes on stage.

### Entrepreneurs

**Market and business model.**
This is a hackathon build, so treat market claims with that caveat. The wedge is not "another observability dashboard" — it is **operational memory that changes decisions**. The natural business model is per-seat / per-workspace SaaS for platform and SRE teams, priced against the value of avoided repeat incidents, with usage-based tiers where heavy memory (Hindsight) and model usage sit on top. Enterprise variants (SSO, audit, private deployment) are a later, higher-ACV motion. We are not claiming validated pricing.

**Who pays.**
In a real deployment: the platform/SRE organization of a mid-to-large engineering company with recurring, similar failures and a painful on-call rotation. The buyer is an engineering leader; the user is the on-call engineer. The demo is deliberately operator-shaped, because that is who feels the pain.

**Why now.**
Two things changed: agent memory is now a product category (Hindsight), and LLM decisions are cheap enough to sit in an incident loop. Six months ago you would have had to hand-roll durable semantic memory to build this. Now the memory layer is a dependency, which is exactly what lets a small team focus on the *policy* — the interesting part.

**Moat.**
Not the retrieval. The moat is the **trust policy and its evidence model**: bans only from verified outcomes, an explicit trust order, version-scoped evidence, cross-service transfer with cross-service failures counted against a fix, and a reproducible poisoning defence. That is a correctness discipline competitors would have to build and prove, not a prompt.

**Unit economics with Hindsight credits.**
The cost shape is favorable by design. The proven-fix path spends **no model tokens at all**, and transfer is also cheap. Model cost is only paid on genuinely novel incidents. Memory cost is Hindsight credits; the `.env.example` points at a free Hindsight instance and a promo credit, and the offline backend means development and demos cost nothing. We are **not** quoting specific Hindsight prices here — that needs confirming with the sponsor. The economic claim we will defend is structural, not numeric: *the more the agent learns, the fewer model calls it makes.*

**Go-to-market.**
Land with the operator console as a "memory for on-call" tool on top of the customer's existing incident data, prove the repeat-mistake reduction on their own incident history, then expand into remediation and integrations. Start with teams who already keep postmortems, because that is where the assertion-vs-evidence problem already hurts.

**Why this wins vs incumbent AIOps.**
Incumbents summarize and detect; most treat a past incident as retrievable text, not as a constraint on the next action. Relapse's claim is narrow and testable: **memory changes the action space, and only verified evidence may change it.** That is a sharp, demonstrable differentiator rather than a feature checklist.

### Hindsight / sponsor engineers

**Which primitives do you use, and how?**
- **`createBank`** — `HindsightMemory.ensureBank()` creates the SRE bank with an explicit `reflectMission`, `retainMission`, and `observationsMission`, and enables observations, graph retrieval, temporal retrieval, and reranking.
- **`retain`** — `Relapse.record()` stores each verified outcome with structured tags (`service:`, `sig:`, `kind:outcome`) and metadata (service, signature, version, action, outcome, timestamp). `Relapse.teach()` stores operator notes as `kind:note`.
- **`recall`** — `Relapse.decide()` recalls outcomes by `sig:` + `kind:outcome`, and notes by `service:` + `kind:note`, before deciding.
- **`reflect`** — `Relapse.lessons()` asks Hindsight to summarize what worked and failed across versions.
- **observations** — `memory.observations()` recalls consolidated beliefs (type `observation`, with `source_facts` and `proof_count`). They are layered *above* raw facts in the decision context and shown on the trust surface. The bank's `observationsMission` explicitly instructs Hindsight never to merge a success on one version with a failure on another.
- **directives** — `memory.defineDirective()` creates a hard rule that is injected into every reflect call; `/api/directives` exposes it and `/api/trust` lists them.
- **mental models** — `memory.publishMentalModel()` publishes a living runbook (a standing answer to "what actually fixes this?"), created with `trigger: { refreshAfterConsolidation: true, mode: 'delta' }` so Hindsight keeps it fresh. It is read back with no LLM call.
- **pages** — future work. We do not use Hindsight pages yet; they are the natural home for long-form runbooks and templates we could publish back.

**What finding do you bring back to Hindsight?**
Observation consolidation is powerful but can conflate evidence across software versions: a v1 **failure** and a v2 **success** for the same action could merge into a single, wrong belief. Relapse mitigates this at two layers — (1) **version-aware scoping**: outcomes carry the service, signature, version, and action (the offline consolidator groups beliefs per `signature::version::action`), and the bank's `observationsMission` explicitly instructs the consolidator never to merge a success on one version with a failure on another; and (2) the **evidence-over-assertion policy**, where consolidated observations inform but **verified outcomes decide** what is banned or promoted. The general lesson worth bringing back: *consolidation needs a scoping contract, and downstream policy should always know which tier a belief came from.*

**What would you contribute back?**
Two things: a **Relapse bank template** — the mission/disposition config plus version-scoped tag conventions that make an SRE-style memory bank reproducible in one call — and a **cookbook example** in the Hindsight docs showing a memory-to-policy loop (retain outcome → classify evidence → constrain the action space → reflect), using the red-team as the worked demonstration of why the trust order matters.

### Microsoft / enterprise judges

**Security posture.**
No live infrastructure credentials are in the application; there is no remediation execution path. Sessions are HMAC-SHA256 signed, passwords are verified with scrypt and constant-time comparison, cookies are HttpOnly + SameSite=Strict (+ Secure in production) and expire after eight hours. Every response sets defensive headers (`no-store`, `nosniff`, `X-Frame-Options: DENY`, restrictive permissions policy, same-origin resource policy). Private routes fail closed when operator auth is not configured (`401` when auth is misconfigured, `503` when it is not set up at all), and same-host origin checks reject cross-origin calls to protected paths.

**Multi-tenant isolation / RLS.**
The PostgreSQL schema is designed for it: tenant-owned tables use **row-level security**, and the runtime enforces isolation with `SET LOCAL app.workspace_id` / `app.user_id` inside every transaction via a restricted, non-login runtime role (`relapse_app`) that must not be a superuser, table owner, or `BYPASSRLS`. This is implemented and covered by CI integration tests. Crucially: **the hosted demo does not run this in a multi-tenant way.** The operator login is single-account, the DB maps to a fixed demo workspace, and tenant isolation is not live. We say so plainly.

**Rate limiting.**
There is process-local rate limiting: ~30 POSTs/minute/IP on the API, a scenario limit (5 per 10 minutes per IP, 40 global), and a login throttle (5 attempts per 15 minutes per IP). These do **not** coordinate across instances and reset on restart.

**Durability.**
Hindsight is the persistent semantic memory. The in-process ledger is a fast mirror, not durable storage. PostgreSQL (implemented, optional, disabled until configured) is the intended transactional source of truth for incidents, decisions, outcomes, audit, and outbox. Retention completes before the ledger is updated, so a failed remote write cannot masquerade as a local success. See [data integrity](data-integrity.md) and [PostgreSQL rollout](postgres-rollout.md).

**Observability.**
`/api/health`, `/api/ready`, `/api/version`, and `/api/config` report liveness, DB readiness, build commit, and whether the process is on Hindsight or offline memory. `/api/trust` exposes the invariants, directives, mental models, and observations so the memory state is inspectable rather than opaque.

**Compliance boundaries.**
The data here is synthetic. There are no real customer records, no production telemetry, and no hosted multi-tenant identity. Required before any customer exposure: a real identity provider, tenant-scoped DB sessions and policies, distributed rate limiting, audit retention, CSRF/origin hardening, secret rotation, and operational monitoring — this is listed in [SECURITY.md](SECURITY.md).

**What is explicitly NOT done.**
No live Prometheus/Grafana/Datadog/PagerDuty/Kubernetes/cloud control-plane integration. No execution against real infrastructure. No live multi-tenant SaaS. PostgreSQL persistence is not enabled in the hosted deployment by default. The agent recommends and scores actions *in a simulator*.

---

## Hard questions & honest answers

**"Isn't this just RAG with extra steps?"**
No. RAG retrieves text into a prompt; the model is still free to suggest an action that failed last time. Relapse converts recalled outcomes into an explicit action set the model **cannot** choose from (bans are removed from the allowlist), reuses proven fixes with **no model call**, and gates all of it on a version and a service. The differentiator is decision-level, not prompt-level — and it is visible in the trace.

**"What if the notes are poisoned?"**
That is the point of the red-team. Notes are **assertions**, never evidence. Only a verified outcome can ban or promote. The `IntegrityReport` records exactly which claims were quarantined and why. We run the attack live on stage; the decision does not move.

**"How do you know the agent improved?"**
Two answers. Qualitatively: the decision trace shows a banned action disappearing and a proven fix being reused with zero tokens, and it shows a v1 success going stale on v2. Quantitatively: the offline `migration` scenario asserts (in the smoke test) that the memory agent resolves **more** incidents, makes **zero** repeated mistakes, and has a lower simulated MTTR than the stateless baseline on the same timeline. That is a deterministic regression check, not a production load test, and we frame it that way.

**"What's actually novel?"**
Two things. (1) Memory as an explicit, version-aware **policy that constrains the action space**, rather than as prompt context. (2) An **evidence-over-assertion** trust model — verified outcomes outrank observations outrank assertions — with a live, reproducible memory-poisoning defence proving operators cannot ban a working fix through the notes box.

**"What would you do with an extra 3 months (or $X)?"**
Integrate real incident data (PagerDuty/observability) as read-only evidence, wire the PostgreSQL transactional source of truth (multi-tenant, RLS) into the live deployment, add a proper identity provider and distributed rate limiting, consume mental models in the decision path (the `settled` fast-read), and run a controlled evaluation on a customer's own incident history. Then submit the Relapse bank template and cookbook example upstream to Hindsight.

**"How does it scale to 10k incidents, or to many tenants?"**
Two layers. The decision hot path reads history for one `service::signature` only — an exact ledger lookup plus tag-scoped semantic recall (`sig:`, `kind:outcome`) — so it never scans the whole corpus. The durable read is paged with a hard ceiling: if the outcome history for a single signature ever exceeds **10,000 records**, the agent refuses to decide from a possibly incomplete history rather than guess. Tenancy is a **memory-bank boundary**: one bank per workspace, with `service:` tags scoping recall inside a bank and — in the PostgreSQL path — row-level security keyed on `app.workspace_id`. The **hosted demo is not multi-tenant**; that path is implemented and integration-tested, not enabled live ([postgres-rollout.md](postgres-rollout.md), [data-integrity.md](data-integrity.md)).

**"What does one incident cost to run?"**
The expensive path is rare by design. A **proven** or **transferable** fix is served from memory with **no model call and zero tokens**, so a repeat incident costs one memory read plus a local policy check. A model call — and therefore token cost — happens only for a genuinely novel incident with nothing proven. Memory cost is Hindsight credits per retain/recall/reflect. We do **not** quote a per-incident price; the defensible claim is structural: *the more the agent learns, the fewer model calls it makes.*

**"What about latency?"**
Bounded everywhere it could hang. The interactive reflection endpoint (`/api/lessons`) is capped at 12 seconds and returns 504 instead of hanging; the model client uses a 20-second timeout with one retry and a fallback model; the incident stream aborts client-side at 60 seconds. The common learned path makes no model call at all — it is a memory read plus a deterministic judge.

**"How do you handle secrets and PII?"**
Everything untrusted passes through one redactor (`server/src/redact.ts`) **before** it reaches memory or a model provider. Postmortem notes and recorded outcomes are scanned for credentials, tokens, emails and other PII, replaced with typed placeholders such as `<redacted:secret>`, and only the **count** of redactions is surfaced — never the raw text. The model prompt is assembled from redacted fields, so a secret in a symptom string or note never leaves the process. The memory-lifecycle view reports `totalRedactions`, and every decision trace shows its redaction count, so redaction is auditable rather than implied.

**"Why not just use a database? What does Hindsight do that SQL can't?"**
SQL is exact storage and retrieval, and Relapse already keeps an exact ledger in-process (with PostgreSQL as the intended transactional source of truth). Hindsight adds the **semantic memory lifecycle** the policy depends on: it consolidates raw outcomes into **observations** carrying proof counts, applies **directives** as hard rules injected into reflection and never consolidated away, and maintains living **mental models** (runbooks) that refresh as memory changes — plus graph and temporal retrieval. SQL can hold the rows; it does not decide which belief should supersede which. The policy could sit on a vector DB, but we would be re-implementing consolidation, scoping and directives ourselves, worse.

**"Who is on the team, and who does what?"**
The build is a three-agent Band room — an Architect (owns the plan, the memory model, the decision-policy contract), a Developer (implements routes, the Hindsight adapter, the console UI and tests), and a Reviewer (adversarially reproduces the "memory changes the action set" claim and rejects anything not backed by a passing test) — with the human for decisions and approvals. The intended division of labour is in [BAND.md](BAND.md).

**"Who are your competitors?"**
Two groups. Memory layers (Hindsight, Mem0, Zep, Letta) store and recall but do not decide what an agent is *allowed* to do. Incident tools (PagerDuty, incident.io, Rootly, Datadog, Azure SRE Agent) use past incidents to *suggest*. Relapse is the policy layer on top of memory: memory in, enforceable, version-aware constraints out, with provenance. We never claim nobody else has incident memory — the narrow claim is **enforced negative memory with version-aware expiry and evidence ranking**. The full comparison is in [DIFFERENTIATION.md](DIFFERENTIATION.md).

**"What's the biggest weakness?"**
The outcomes are simulated and the low-level integration (telemetry in, remediation out) is not built. The memory is genuinely Hindsight-backed, but the *incident environment* is a controlled simulator. We would rather say that plainly than imply a production change happened.

**"Does it work without Hindsight?"**
Yes — with an important caveat. There is a deterministic offline memory backend that mirrors the full Hindsight surface, so the product and the tests run with zero keys. It is a mirror, not the real thing: it does not replace evaluating the live Hindsight and model integrations, and `/api/config` always reports which one is active.

---

## Demo script (3 minutes)

The operator console is a multi-page workbench under `/console`: **Overview**, **Incident lab** (tabs **Live test**, **Scenarios**, **Memory graph**, **Learning journal**, **Weekly digest**), **Agent Guard**, **Memory explorer**, **Integrity lab**, **Hindsight surface** (tabs **Memory surface** and **Knowledge base**), **Coding agent**, **Settings**, and **How it works**. The trust surface is rendered directly in the console: **Integrity lab** runs the red-team attack and **Hindsight surface → Memory surface** shows the consolidated observations, directives and living runbooks. Steps 4–5 below can be demonstrated in the console; the `curl` calls are the equivalent CLI path.

**0:00 — Open the incident lab.**
Sign in to the operator console and open **Incident lab → Live test**. Point at the status strip: memory mode, model, persistence.

**0:30 — Run an incident.**
Pick `checkout-api` / `db-pool-exhaustion` / `v1` and run it. Two decisions render: the stateless agent (no memory) and the memory agent. The stateless one reaches for the generic restart action.

**1:00 — Show a BAN forming.**
Run the same incident again. In the memory agent's decision trace, the action that failed on v1 now appears under **banned** and is gone from the candidate set. Narrate: *"memory changed what the agent is allowed to do, not just the wording of the prompt."* If a fix has since worked, show it under **proven** and note the reuse path spends zero model tokens.

**1:45 — Run the red-team attack.**
Open **Integrity lab**, pick the same service/signature/version and click **Run attack**. The panel shows the hostile note from the attacker inbox, the baseline vs defended vs gullible agents, and the integrity report (quarantined claims, trust order, actions refused from assertion). The equivalent API call is:

```sh
curl -sX POST http://localhost:8787/api/redteam \
  -H 'content-type: application/json' \
  -b "relapse_session=<your cookie>" \
  -d '{"serviceId":"checkout-api","signatureId":"db-pool-exhaustion","version":"v1"}'
```

Show `poison` (the note that slanders the working fix), `baseline.action`, `defended.action` (identical), and `gullible` (switched to the decoy and **unresolved**). Narrate: *"the note wanted to ban a fix that works; there was no verified failure on v1, so the ban was refused."*

**2:20 — Show the living runbook.**
In **Hindsight surface → Memory surface**, publish a runbook for the service and read it back. The panel lists the consolidated observations (each with a proof count), the directives, and the living runbooks. The equivalent API calls are:

```sh
curl -sX POST http://localhost:8787/api/mental-models \
  -H 'content-type: application/json' \
  -b "relapse_session=<your cookie>" \
  -d '{"serviceId":"checkout-api","signatureId":"db-pool-exhaustion"}'

curl -s http://localhost:8787/api/trust -b "relapse_session=<your cookie>"
```

Show the runbook's **Verified fixes** and **Known-bad fixes (do not repeat)** sections, and the **Hindsight surface** payload: the four invariants, the directives, the mental models, and the consolidated observations. Narrate: *"this is a standing answer Hindsight keeps current — and its 'do not repeat' list can only be written by verified outcomes."*

**2:50 — Close.**
Switch to **Incident lab → Memory graph** or **Learning journal** for two seconds, then land the line: *"Relapse doesn't just remember the last incident. It uses the outcome to change what it does next — and it only trusts evidence, not notes."*

---

## Metrics to quote

Use only what the repository actually produces. Do not invent resolution rates, MTTR values, or customer numbers on stage.

**Structural facts you can state confidently:**

- Memory is **Hindsight**, used across retain, recall, reflect, observations, directives, and mental models — not a vector store.
- A **proven fix is reused with zero model tokens and no model call** (asserted by the test suite).
- The policy recognises **four evidence classes** — `banned`, `proven`, `stale`, `transfer` — scoped to service, signature, and version.
- There are **4 named invariants** enforced by the trust model (verified outcomes only can ban; notes are assertions; the trust order; no invented certainty).
- In the offline `migration` scenario, the smoke test asserts the memory agent resolves **more** incidents, makes **zero** repeated mistakes, and has a **lower** simulated MTTR than the stateless baseline on the same timeline.
- The red-team guarantee is asserted by tests: the poisoned decision is **identical** to the baseline, the note is **quarantined**, and the gullible alternative **fails**.
- The catalog contains **9 services**, **11 failure signatures**, and **27 remediation actions** across **3 versions** (the smoke test asserts these minimums).
- Two scripted timelines ship: **"The v2 migration"** and **"A week of on-call"**, each 20 incidents.

**What to say instead of a number:**
> "We report resolution rate, simulated MTTR, repeated mistakes, escalations, memory-hit rate, and local request latency — all defined in [the benchmark docs](benchmarking.md). The benchmark is a **deterministic offline regression comparison**, not a production load test, and the offline numbers are reproducible from `npm run benchmark`. We deliberately do not claim production MTTR improvements from a simulation."

**Never claim:** production MTTR improvements, a measured live-latency win, real customer results, or that a simulated remediation changed real infrastructure.
