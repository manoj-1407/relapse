# Relapse — the on-call agent that remembers which fixes failed

> **Hindsight hackathon · AI Agents That Learn Using Hindsight**
> Incident response is the clearest place where *institutional memory* pays for itself. Relapse is an SRE agent backed by long-term memory: it records which remediation worked or failed, and on **which service version** — helping it avoid known bad fixes, transfer relevant lessons across services, and escalate before burning an outage.

---

## 1. The problem

Production incidents repeat. Not because engineers forget, but because **the system does**:

- An engineer finds the fix at 3 a.m., writes it in a postmortem nobody re-reads, and six weeks later a different on-call picks the exact same wrong action.
- A remediation that worked perfectly on **v1** quietly makes things *worse* after the platform ships **v2**. Nothing in the tooling notices the regression.
- The payments team solved pool exhaustion in March. The inventory team rediscovers it from scratch in June.

A stateless agent — and, honestly, a tired human — starts every incident from zero. It has the runbook. It does not have the history.

**Relapse gives the agent the history.**

---

## 2. The idea in one loop

```
        ┌──────────────────────────────────────────────────────────────┐
        │  1. INGEST   service · failing signature · running version    │
        └───────────────────────────────┬──────────────────────────────┘
                                        ▼
        ┌──────────────────────────────────────────────────────────────┐
        │  2. RECALL   Hindsight → relevant outcomes + postmortem notes │
        │              scoped by signature + version                    │
        └───────────────────────────────┬──────────────────────────────┘
                                        ▼
        ┌──────────────────────────────────────────────────────────────┐
        │  3. GUARD    build BANNED / PROVEN / STALE sets                │
        │              proven fix ⇒ reuse it, 0 model tokens             │
        │              recalled failures on this version ⇒ forbidden     │
        └───────────────────────────────┬──────────────────────────────┘
                                        ▼
        ┌──────────────────────────────────────────────────────────────┐
        │  4. DECIDE   else ask the LLM — armed with the forbidden list  │
        │              escalate to a human after MAX_STRIKES failures    │
        └───────────────────────────────┬──────────────────────────────┘
                                        ▼
        ┌──────────────────────────────────────────────────────────────┐
        │  5. RETAIN   write the verified outcome back to Hindsight      │
        │              (+ mirror to an exact local ledger)               │
        └──────────────────────────────────────────────────────────────┘
```

The agent only ever learns **what it could have observed on call** — it never peeks at ground truth. It verifies by trying, and remembers by retaining.

---

## 3. How Hindsight memory is used (the required explanation)

Hindsight is not a wrapper around the LLM here — it is the **long-term memory layer** used by the decision loop. All four primitives are load-bearing:

| Hindsight primitive | Where Relapse uses it | Why it matters |
| --- | --- | --- |
| **`createBank`** | `HindsightMemory.ensureBank()` creates a named bank with a **background** and a **disposition** (`skepticism: 4, literalism: 5, empathy: 2`) — the personality of a senior SRE who trusts evidence over vibes. | Gives the memory a consistent point of view across the whole fleet. |
| **`retain`** | `Relapse.record()` retains **every verified outcome** with structured `tags` (`service:*`, `sig:*`, `kind:outcome`) and `metadata` (`{ version, action, outcome, at }`). `Relapse.teach()` retains human postmortem notes as `kind:note`. | Structured tags narrow recall by service, signature, and memory kind; metadata carries the version and outcome used by the agent's policy checks. |
| **`recall`** | Before each decision, `Relapse.decide()` recalls by `sig:*` + `service:*` to build the banned / proven / stale sets, and recalls `kind:note` to inject the team's postmortems into the prompt. | This is the moment memory changes behaviour: a fix proven to fail is **excluded from the model's options**, not merely suggested against. |
| **`reflect`** | `Relapse.lessons()` (the console's *On-call journal*) asks Hindsight to summarise *"which fixes keep failing, and on which versions."* | Turns a pile of raw outcomes into an actual **lesson** a human can read. |

**A hit vs. a miss changes the outcome, measurably.** Two mechanisms make memory visible:

1. **Zero-token reuse** — if a fix is already proven on this exact version, the agent takes it and makes **no model call at all** (`Decision.source = 'memory'`, `tokens = 0`, confidence `0.98`).
2. **Cross-service transfer** — a relevant outcome for the same signature + version from *another* service can be recalled and reused (`Decision.source = 'transfer'`), allowing the fleet to benefit from another team's incident.

### Belt and braces: a deterministic ledger

Semantic recall can be fuzzy, so Relapse separates semantic memory from exact transactional history. Hindsight stores semantic outcomes and postmortem notes; PostgreSQL can store exact incident, decision, outcome, audit, outbox and interactive-session records. When PostgreSQL is enabled, exact same-service and cross-service outcomes are read from it before policy decisions, and existing Hindsight outcomes are backfilled idempotently before cutover. The import is capped at 10,000 records and startup fails rather than switching with incomplete history. The in-process `Ledger` remains a fast mirror, not the durable source of truth. PostgreSQL is deliberately disabled by default until a restricted runtime role and a separate migration connection are configured. Without that activation, the demo relies on Hindsight plus its process-local ledger and does not guarantee strict no-repeat behavior across restarts.

> Turn Hindsight off and the agent measurably degenerates to the stateless baseline. That is the proof the memory is central, not cosmetic — see §6.

---

## 4. The demo: the learning curve, side by side

The core demo is an **A/B harness**: the same scripted timeline of incidents is replayed twice — once by a **stateless agent** (no memory) and once by the **Hindsight agent** — and both are scored on every incident.

Live result for the **“v2 migration”** scenario (20 incidents, offline deterministic engine):

| | Stateless agent | Hindsight agent |
| --- | :---: | :---: |
| Incidents resolved | 1 / 20 | **14 / 20** |
| Mean time to resolve | ~503 min | **~218 min** |
| **Repeat mistakes** | 9 | **0** |
| Memory hits | 0 / 20 | **20 / 20** |

The story the judges are meant to feel in 60 seconds:

1. The agent meets *db-pool-exhaustion on v1* → no memory → it reaches for the textbook **restart pods** → **it fails** → it retains that.
2. Same incident again → restarts are **banned** → it tries the next fix → **works** → retained as *proven*.
3. The platform ships **v2**. The old fix is now marked **stale**, not proven → the agent distrusts it, finds the new version-specific fix, and stops repeating itself.
4. `payments-gateway` and `inventory-api` hit the *same signature on the same version* → they **inherit the fix for free** (cross-service transfer).
5. After three failed fixes on one version the agent **escalates to a human** instead of burning the outage.

---

## 5. Try it

### Option A — zero setup (offline demo mode)

No API keys, no network. An in-process memory backend + a deterministic heuristic stand-in for the LLM run the entire product, so the live demo **cannot break on stage**.

```bash
npm install
npm run dev          # http://localhost:5173  (web)  +  http://localhost:8787 (api)
```

### Option B — the real thing (Hindsight Cloud + an OpenAI-compatible LLM)

```bash
cp .env.example .env
#   HINDSIGHT_API_KEY=...      # https://ui.hindsight.vectorize.io  (promo MEMHACK1218 = $50 credits)
#   LLM_API_KEY=...            # Groq / OpenAI-compatible provider
#   GEMINI_API_KEY=...         # alternatively, Gemini-only config is detected automatically
npm run dev
```

The API auto-detects the keys. Render uses a stable Hindsight bank (`relapse-mxsj2vbs` by default), so a server restart does not silently switch to an empty bank. `/api/config` reports `memoryMode: "hindsight"` when live, `"offline"` otherwise. Force offline at any time with `RELAPSE_OFFLINE=1`.

### Production

```bash
npm run build        # builds the web SPA into web/dist
npm start            # Fastify serves the API AND the built SPA on :8787
```

### Tests

```bash
npm test             # backend unit + API-contract tests (forced offline, deterministic)
npm run test:e2e     # Playwright browser tests against the production build
npx playwright install chromium
npm run smoke        # boots the real server and asserts the learning curve end-to-end
npm run typecheck    # server + web, strict
npm audit --audit-level=low
npm run test:postgres  # PostgreSQL integration tests; requires TEST_DATABASE_URL and TEST_MIGRATION_DATABASE_URL
```

### Deploy on a free tier

The whole product is a single Fastify server that serves the API **and** the built SPA, and it runs with **no API keys** (offline demo mode) — so it deploys to any free Node host as one service.

- **Render (recommended, free):** push to GitHub → Render dashboard → **New → Blueprint** → pick the repo. [render.yaml](./render.yaml) sets the build/start commands; live providers are enabled when their API keys are configured. You get a public URL in a couple of minutes.
- **Any Docker host (Koyeb, Fly.io, Railway, …):** the [Dockerfile](./Dockerfile) builds the SPA and serves it on `$PORT`.

To run with real Hindsight + an LLM in the cloud, add `HINDSIGHT_API_KEY` and `GEMINI_API_KEY` as environment variables. Set `HINDSIGHT_BANK_ID` to a stable bank ID if you need to select a specific existing bank; the default is `relapse-mxsj2vbs`. Set `RELAPSE_OFFLINE=1` only to force offline mode.

PostgreSQL persistence is optional and stays off until explicitly configured. Apply migrations with a privileged `DATABASE_MIGRATION_URL` using `npm run migrate -w server`, create a separate `NOINHERIT` runtime login and grant it membership in the non-login `relapse_app` role, then set `DATABASE_URL` to that runtime login and `RELAPSE_DB_ENABLED=1`. The runtime rejects superusers, `BYPASSRLS` roles and table owners. `RELAPSE_DB_MIGRATE=1` enables controlled startup migrations when the migration URL is also configured. See [the PostgreSQL rollout guide](./docs/postgres-rollout.md). The current demo is a single shared tenant and has no end-user authentication; do not treat it as a multi-tenant SaaS deployment.

---

## 6. What memory unlocks (features)

- **Version-aware forgetting** — a fix that worked on v1 is *stale* on v2 by default; stale fixes are de-prioritised, not trusted.
- **Ban-by-evidence** — a failed fix found in PostgreSQL exact history (when enabled), the in-process ledger, or Hindsight recall is removed from the model's options for that version. The in-process ledger is only a fast mirror; PostgreSQL is the durable exact store when configured.
- **Zero-token reuse** — proven fixes are applied without an LLM call.
- **Cross-service knowledge transfer** — a fix proven on a signature+version elsewhere in the fleet can be reused when relevant history is recalled.
- **Human postmortems as first-class memory** — `teach` writes a note; the agent recalls it into the next decision.
- **Deterministic escalation** — after `MAX_STRIKES` (3) failed fixes, page a human.
- **Guard rail** — if memory is unreachable, the agent **refuses to act blind** and escalates, rather than guessing.

---

## 7. The interface

A world-class operator console, not a chat box:

- **Story-driven landing page** — problem → memory → how → live demo → why-it-wins, with reveal-on-scroll.
- **Glassmorphism design system** with a full **dark / light** theme (`data-theme`), gradient type, noise, beams and hairline highlights.
- **3D hero** with a rotating chip carousel, orbit rings and cursor-driven parallax (respects `prefers-reduced-motion`).
- **Real-time physics canvas** of floating particles behind the UI.
- **Skeleton loading everywhere** — incident decisions stream over **SSE** (`/api/incident/stream`) so each reasoning stage (`ingest → stateless → recall → on → done`) skeleton-loads as it resolves.
- **Memory force-graph** (d3-force) of services → signatures → actions, coloured by good/bad outcomes.
- **Reasoning traces** — every decision shows its banned / proven / stale / transfer sets and a step-by-step trace.
- **Metrics board** — MTTR, pages, bad fixes, memory-hit rate, and a per-incident success curve, stateless vs. memory.
- **On-call journal** — reflection + teach panels and a bank inspector.

---

## 8. Architecture

```
relapse/
├─ server/                    Fastify + TypeScript API
│  ├─ catalog.ts              the world: services, signatures, actions, TRUTH (ground truth)
│  ├─ agent.ts                Relapse.decide / record / teach / lessons  ← the core loop
│  ├─ llm.ts                  LLM choice (Groq/OpenAI-compatible) + deterministic offline fallback
│  ├─ memory.ts               MemoryBackend: HindsightMemory (SDK) + OfflineMemory
│  ├─ ledger.ts               exact append-only mirror of every outcome
│  ├─ engine.ts               dual-agent A/B scenario runner
│  ├─ metrics.ts / graph.ts   scoring + memory force-graph
│  └─ server.ts               HTTP API + SSE + serves the built SPA
├─ web/                       React 19 + Vite + Tailwind v4
│  ├─ components/landing/     the story (Hero, Sections)
│  ├─ components/console/     Simulator, ScenarioView, MemoryGraph, MetricsBoard, Decision, Lessons
│  └─ components/ui/          glass primitives, charts, skeletons
└─ scripts/smoke.mjs          end-to-end smoke test
```

**Key API endpoints:** `GET /api/config · /api/catalog · /api/scenarios · /api/graph · /api/memory · /api/lessons · /api/session`
`POST /api/incident (·/stream) · /api/scenario · /api/postmortem · /api/reset`

---

## 9. Built against the scorecard

| Criteria | Weight | Where it lives |
| --- | :---: | --- |
| **Innovation** | 30% | Longitudinal memory that changes behaviour over time, plus cross-service transfer — most “agents” are stateless with extra steps. |
| **Use of Hindsight memory** | 25% | All four primitives are load-bearing (§3); remove Hindsight and the agent degenerates to the baseline (§6). |
| **Technical implementation** | 20% | Typed TS monorepo, Fastify, SSE streaming, dual-agent harness, deterministic offline fallback, 50 unit/contract tests + 3 Playwright browser tests + a smoke test. |
| **User experience** | 15% | Story-driven site + dark/light glass console with live traces, force-graph, streaming skeletons (§7). |
| **Real-world impact** | 10% | Fewer repeat mistakes and shorter MTTR — directly measurable in the simulation, instantly recognisable to anyone who has carried a pager. |

---

## 10. Tech stack

**Backend** Fastify 5 · TypeScript · PostgreSQL (`postgres`) · `@vectorize-io/hindsight-client` · `openai` SDK (Groq default: `openai/gpt-oss-120b` / Gemini 3.5 Flash-Lite with Gemini 3.8 Flash fallback when GEMINI_API_KEY is used alone) · vitest 5
**Frontend** React 19 · Vite · Tailwind v4 · d3-force · lucide-react
**Memory** Hindsight (Vectorize) — `createBank / retain / recall / reflect`

> Promo code **MEMHACK1218** — $50 of Hindsight Cloud credits (add in Billing after registering).
