# Relapse: final work order (HackwithHyderabad 4.0, top-50 round)

Goal: win a room of Hindsight, Microsoft, founder and developer judges. Judging weights: Innovation 30, Hindsight memory 25, Technical 20, UX 15, Impact 10.
Time: about 7 days. Everything below ships in that time, in priority order.
This is the single source of truth. If a task cannot be done, write the reason in `docs/HUMAN_TODO.md` and move on — do not silently drop it.

## Rules for the coding agent (read first)
1. Never fabricate results. Any number, benchmark or "finding" in docs, UI or README must come from a command that was actually run, with the backend labelled (offline vs live Hindsight).
2. Never present offline-mirror output as Hindsight behaviour.
3. One task = one commit, conventional message (`feat:`, `fix:`, `docs:`, `chore:`). Before each commit run `npm run typecheck && npm test && npm run build`. Before each push to main also run `npm run test:e2e && npm run smoke`.
4. Do not weaken or delete tests to get green. Do not add dependencies without a one-line reason in the commit.
5. Keep `main` deployable at all times. Work on branches, merge by PR with green CI.
6. Do not claim multi-tenant isolation, production MTTR gains or real remediation. Remediation is simulated; say so first.
7. Do not commit secrets. The test corpus in `server/test/redact.test.ts` already assembles fake tokens at runtime so GitHub push protection stays quiet — keep it that way.

## Verified facts the plan is built on (do not re-litigate; re-verify only if code moved)
- Repo is an npm-workspaces monorepo: `server` (Fastify 5) + `web` (React 19 + Vite 8 + Tailwind v4 + d3-force). Entry: `server/src/index.ts`, UI shell: `web/src/App.tsx`.
- Routing today: `/console*` -> `Workbench`; other known paths -> `ROUTES` table in `web/src/site/pages.tsx` (20 routes); `/` -> the **legacy** `Landing` in `web/src/components/Landing.tsx`; anything else -> 404.
- **Root cause of "production looks unchanged":** `/` renders the legacy landing page, which only has scroll anchors and does not link `/console` or the new pages. A judge who opens the root URL never finds the product. This is the single highest-value UX fix in the repo (see P0-3).
- Console is 9 components in `web/src/components/console/`. Too many for a 3-minute look (see P2 IA).
- Production web bundle measured at build: `dist/assets/index-*.js` = 524 kB raw / **152 kB gzip** — just above the 150 kB gzip target. Code-splitting is required, not optional (P2).
- Redaction (P0-5) shipped in `beffb22`: `server/src/redact.ts`, wired into `agent.record`, `agent.teach`, `llm.buildPrompt`; count surfaced on the postmortem form. 5 tests, 13-token corpus. Fails closed.
- Experiment fix shipped in `beffb22`: `scripts/hindsight-experiment.ts` polls for consolidation up to 3 min and exits **INCONCLUSIVE** (writes nothing) when no beliefs appear. Offline run still passes.
- Tests today: 84 pass, 5 skipped (`server/test/database.test.ts` — Postgres, need `TEST_DATABASE_URL`). Never claim the 5 ran.
- CI today: only `.github/workflows/ci.yml` (jobs `verify` + `postgres-schema`). Missing Dependabot, CodeQL, gitleaks, Lighthouse, Docker smoke, nightly live job.
- `render.yaml`: `NODE_ENV production`, `TRUST_PROXY 1`, `RELAPSE_PUBLIC_DEMO "0"` (login-gated), admin creds + `RELAPSE_AUTH_SECRET` with `sync: false`. **Does NOT set `HINDSIGHT_API_KEY` or `LLM_API_KEY`** — they must be in the Render dashboard or the site silently runs the offline mirror.
- Missing at repo root: `LICENSE`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `CHANGELOG.md`, `SECURITY.md`, issue/PR templates.
- `docs/` today: `DEMO_GUIDE.md`, `DIFFERENTIATION.md`, `JUDGE_QA.md`, `SECURITY.md`, `benchmarking.md`, `data-integrity.md`, `experiments/hindsight-version-conflation.md`, `postgres-rollout.md`.
- `scripts/` today: `benchmark.mjs`, `smoke.mjs`, `hindsight-experiment.ts`.
- **Hindsight client capability (verified from `node_modules/@vectorize-io/hindsight-client/dist/index.d.ts` and `generated/sdk.gen.ts`)** — the surface is far larger than what Relapse uses. Confirmed wrappers/methods:
  - Version/features: `getVersion()` -> `{ api_version, features }` (e.g. `features.observations`). Use this for the live badge and proof, not guesswork.
  - Banks: `createBank`, `setMission`, `getBankProfile`, `getBankConfig`, `updateBankConfig`, `resetBankConfig`, `updateBankDisposition`, `addBankBackground`, `listBankAliases`/`createBankAlias`/`deleteBankAlias`/`setBankAliasPrimary`, `cloneBank`.
  - Memory: `retain`, `retainBatch`, `retainFiles`, `recall(bankId, q, { types, tags, budget, preferObservations })`, `reflect`, `listMemories`, `getMemory`, `getMemories`, `listTags`, `clearBankMemories`.
  - Learning layer: `listDirectives`/`createDirective`/`updateDirective`/`deleteDirective`; `listMentalModels`/`createMentalModel`/`updateMentalModel`/`refreshMentalModel`/`dryRunRefreshMentalModel`/`clearMentalModel`/`getMentalModelHistory`.
  - Consolidation: `triggerConsolidation`, `recoverConsolidation`, `previewConsolidationStrategies`, `listObservationScopes`, `clearObservations`, `clearMemoryObservations`.
  - Operations (async job status): `listOperations`, `getOperationStatus`, `cancelOperation`, `retryOperation`, `deleteOperation`.
  - Entity graph: `getGraph`, `getEntityGraph`, `listEntities`, `getEntity`, `regenerateEntityObservations`.
  - Knowledge base + pages: `createKnowledgeBank`, `listKnowledgeBanks`, `ingestKnowledgeTexts`, `ingestKnowledgeFiles`, `searchKnowledgeBank`, `listKnowledgeDocuments`, `getKnowledgeDocument`; `getPageTree`, `createPage`, `getPage`, `searchPages`, `updatePageNode`, `exportPages`, `createKnowledgePage`.
  - Governance/cost: `listAuditLogs`, `auditLogStats`, `listLlmRequests`, `llmRequestStats`, `getAgentStats`, `getStatsSummary`, `getMemoriesTimeseries`.
  - Webhooks: `listWebhooks`, `createWebhook`, `updateWebhook`, `deleteWebhook`, `listWebhookDeliveries`.
  - Bank templates: `exportBankTemplate`, `importBankTemplate`, `getBankTemplateSchema`, `exportBankTransfer`, `importBankTransfer`, `importBank`.
  - Introspection: `dryRunExtractMemories`, `previewPrompt`, `testBankLlm`.
  - Caveat: the client ships these, but the **server** may gate them. Gate each new UI/tool on `getVersion().features` at runtime and degrade gracefully.

## Things only the human can do (agent: do not attempt, just keep the checklist in `docs/HUMAN_TODO.md`)
- Put `HINDSIGHT_API_KEY` and `LLM_API_KEY` in the Render dashboard; confirm `/api/config` reports Hindsight, not offline.
- Run `npm run experiment` with the live key and approve the result. If INCONCLUSIVE, enable observations on the bank and rerun.
- Install Band Desktop and use it for real (see P0-2), take screenshots into `docs/band/`.
- Content guide deliverables (article, social post, video) for every team member.
- Outreach messages, LinkedIn posts, Slack introductions (personal voice). Open the Hindsight cookbook PR after the live result is in.

## P0: blockers (days 1-2)

### P0-1 Live Hindsight proof
- Console header shows a visible badge "Memory backend: Hindsight (live)" (green) / "Offline mirror" (amber, unmistakable) fed by `/api/config`. Amber must never look like success.
- Add a "Proof" panel on the Hindsight surface: bank id, retained item count, last retain/recall timestamps and latency, and a deep link to the Hindsight dashboard for that bank.
- Add `scripts/live-proof.ts` (`npm run proof`): refuse to run when `memoryMode()` is `offline`; then `getVersion()` (print `api_version` + `features`), `createBank`, retain 6 outcomes, `recall` them, `reflect`, `listDirectives`, `listMentalModels`, count consolidated observations. Print PASS/FAIL per step with latency and exit non-zero on any failure.
- Also expose a read-only `GET /api/proof` that runs the cheap subset (`getVersion`, counts) so the badge and proof panel read real server data.
- Done when: `npm run proof` against live Hindsight prints all PASS, the badge shows live, and the proof panel shows a non-zero retained count.

### P0-2 Band AI Desktop (mandatory per the rules; currently zero mentions in the repo)
- Read the Band docs. Create `docs/BAND.md` describing exactly how Band was used to build Relapse (which agents coordinated, what was delegated, what worked and what did not).
- The human supplies real screenshots into `docs/band/`. The agent must not invent usage; write clearly-marked TODO placeholders until screenshots exist.
- Stretch if Band supports it: expose Relapse as a callable agent/tool (see P1-3) and describe the call.
- Add a "Built with Hindsight, Gemini and Band" section to the README linking `docs/BAND.md`.
- Done when: BAND.md has real content and screenshots and the README links it.

### P0-3 Judge mode and the front-door fix
- **Fix the front door first.** `/` must send a judge to the product. Either render the new marketing home at `/` or add a prominent, above-the-fold "Open the incident lab" / "Watch the 90-second story" CTA on the legacy `Landing` that navigates to `/console?tour=1`. Keep the legacy page reachable at `/legacy` only if desired.
- `/console?tour=1` (and the landing CTA) autoplays a guided 90-second story: v1 incident -> memory blocks a repeat -> v2 upgrade makes a fix stale -> two strikes page a human -> poisoned note rejected -> reflect summary. Captions on screen, pause/skip, keyboard-accessible, reduced-motion safe.
- Every step calls the real API (no canned animation) and shows the Hindsight recall that drove the decision.
- Done when: first-time visitor on a phone reaches the end without typing, in under 2 minutes, zero console errors, and a Playwright test covers the path.

### P0-4 Resilience for a crowded demo
- Gemini free tier will rate-limit when many judges click at once. Add a request queue with a visible "queued" state, exponential backoff with jitter, and a circuit breaker that falls back to the deterministic policy and labels the decision `fallback` — never a blank error.
- Per-visitor sandbox: TTL (30 min idle), hard cap, and a one-click "start fresh" that resets only that visitor.
- Keep-warm: document an UptimeRobot/cron-job.org ping of `/api/health` every 5 minutes; add `docs/RUNBOOK.md` with plans A/B/C (live site; local laptop on a hotspot; recorded video on desktop + phone).
- Global kill-switch env `RELAPSE_READONLY=1` that makes the demo read-only if abused.
- Load test `scripts/loadtest.mjs` (autocannon) simulating 50 concurrent visitors; record p50/p95 and error rate in `docs/benchmarking.md`.
- Done when: the load test passes with 0 5xx and every degraded state is labelled in the UI.

### P0-5 Secret and PII redaction before memory (DONE — keep green)
- `server/src/redact.ts` strips API keys, bearer tokens, JWTs, URLs with credentials, key:value secrets, emails, IPs, AWS/Google/GitHub/Slack/Stripe keys, private-key blocks; returns `{ text, count, kinds }`.
- Wired into `agent.record`, `agent.teach` and `llm.buildPrompt`; count surfaced on the postmortem form.
- Unit tests with a runtime-assembled corpus (so scanners stay quiet). Done: no secret survives into retained content in tests.
- Follow-up (P2): also redact before anything reaches structured logs, and show the kind breakdown in the decision trace.

## P1: depth and differentiation (days 3-5)

### P1-1 Use more of Hindsight, honestly (all of the below are confirmed in the client — gate on `getVersion().features`)
- **Pages / knowledge base for runbooks:** auto-generate a versioned runbook page per service+signature using `createPage`/`updatePageNode`/`getPageTree`, with a "regenerate from evidence" button backed by `refreshMentalModel`. Show history via `getMentalModelHistory`.
- **Entity graph:** surface `listEntities`/`getEntityGraph`/`getEntity` (services, versions, people) in a new tab of the Memory explorer, with `regenerateEntityObservations` exposed as an operator action.
- **Bank profile:** show and allow editing of bank mission/disposition (`getBankProfile`, `updateBankDisposition`, `addBankBackground`, `setMission`) in Settings.
- **Shared knowledge bank + aliases:** use `createKnowledgeBank` + `createBankAlias` so a fix learned on one service transfers to another; show the transfer in the decision trace and count it in analytics.
- **Operation status:** replace any blind waiting with `triggerConsolidation` + `getOperationStatus`/`listOperations` so the UI can show "consolidating…" honestly.
- Done when: each feature has a UI surface, a test against the stateful mock/offline mirror, and a live proof line in `npm run proof`.

### P1-2 Real inputs, not just a simulator
- `POST /api/ingest/alertmanager`, `/api/ingest/pagerduty`, `/api/ingest/generic`: accept real alert payload shapes, map to an incident (service, signature, version, symptom), HMAC-signed with a shared secret, rate-limited, schema-validated.
- Alternative path worth noting: Hindsight itself supports `createWebhook`/`listWebhookDeliveries`; document the option but keep our own ingest as the demo path.
- Sample payload files in `docs/samples/` and a `curl` snippet on the landing page and in Settings.
- Action adapters interface (`server/src/actions/`): `simulated` (default) and `dryRunKubectl` (prints the command only, never executes). Document that execution is out of scope.
- Done when: a curl of a sample Alertmanager payload produces a decision trace in the UI.

### P1-3 MCP server and CLI
- Expose Relapse as an MCP server with tools `recommend_fix(incident)`, `record_outcome(...)`, `explain_decision(id)`. Use the official MCP SDK; stdio and HTTP transports; tests with a client.
- Tiny CLI `relapse` (`ask`, `record`, `lessons`, `proof`) calling the HTTP API.
- Why: Hindsight and Band are agent ecosystems; "any agent can ask Relapse what not to do" is the integration story.

### P1-4 Realistic data
- `data/incidents/`: 30+ realistic incidents (db pool exhaustion, DNS, cert expiry, OOMKilled, bad deploy, queue backlog, cache stampede, noisy neighbour, expired secret, disk full) with realistic logs, symptoms, versions, and which fixes failed/worked. Base patterns on well-known public postmortems; label them synthetic.
- Scenario picker in the Incident lab loads these; add a 20-incident "week on call" replay.

### P1-5 Cost and speed metrics (answers "would anyone pay")
- Track and show, from real engine/API counters (not constants): LLM calls avoided because a proven fix was reused, tokens saved, median decision latency, repeated mistakes prevented, pages avoided.
- Where useful, corroborate with Hindsight's own `listLlmRequests`/`llmRequestStats` and `getStatsSummary`.
- `docs/BUSINESS.md`: customer (small SRE teams of 5-50 engineers), pain, pricing logic (per service, per month), competitors (PagerDuty AIOps, incident.io, Rootly, Datadog), the honest differentiator. Mark every market claim "verify before quoting" and cite sources; invent nothing.

### P1-6 Contribute back to Hindsight (sponsor value and connections)
- `contrib/hindsight-cookbook/relapse.md` + runnable example: "outcome memory with version scope and evidence ranking".
- `contrib/bank-template.json` generated with the real `exportBankTemplate` output (not hand-written), plus `getBankTemplateSchema` validation.
- Prepare, but do not open, a PR to `vectorize-io/hindsight` (docs/cookbook) and a PR/entry for `vectorize-io/self-driving-agents`. The human opens them after the live experiment result is in. Draft an issue only if the live experiment shows real conflation.
- Publish `docs/experiments/` results only from live runs. Keep the offline report but rename it `hindsight-version-conflation-offline.md` with an "OFFLINE MIRROR, NOT HINDSIGHT" banner at the top.

## P2: product polish (days 4-6)

### Information architecture (cut and merge)
- Nine console pages is too many for a 3-minute judge. Console default landing = Incident lab with Judge mode. Merge Overview + Analytics into one "Overview". Merge Knowledge base into the Hindsight surface as a tab. Move Applications into the landing page only. Keep: Incident lab, Memory explorer, Integrity lab, Hindsight surface, Overview, Settings.
- Remove or hide anything in the UI that claims more than the demo does (multi-tenant, RLS). Keep the truthful version in `docs/SECURITY.md`. (There are ~13 UI occurrences today, e.g. `web/src/site/pages.tsx` and `web/src/site/Architecture.tsx`.)

### Frontend/UX
- Code-split: lazy-load the console, charts and d3 graph so the landing page ships under 150 kB gzip (currently 152 kB). Target Lighthouse >= 90 on performance, accessibility, best practices, SEO; add Lighthouse CI.
- `PhysicsField` canvas: pause when the tab is hidden, off for `prefers-reduced-motion`, capped DPR, disabled on low-end mobile.
- Accessibility: only ~15 aria attributes exist today. Add landmarks, focus rings, keyboard navigation for every control, `aria-live` for decision results, contrast >= 4.5:1 in both themes, axe checks in Playwright.
- States: skeletons, empty states with a next action, inline errors with retry, offline banner, toasts for retain/recall success including latency.
- Mobile pass at 360px and 768px for landing and Incident lab.
- Decision trace: for every decision show the ordered evidence (ledger, Hindsight recall, directive, model) with sources and the redaction count. This is the core "memory is the star" screen.
- Share link: copy a read-only, sandbox-scoped permalink of a decision trace.
- Meta: OG image, title, description, favicon, `robots.txt`, `sitemap.xml`.

### Backend
- Structured logging (pino) with request ids, no secrets, no PII; `/metrics` (Prometheus) behind a flag.
- Zod validation on every route, consistent error envelope `{ error: { code, message, requestId } }`, OpenAPI at `/api/openapi.json`, a served docs page.
- Idempotency keys on retain-producing routes so retries never double-write memory.
- Graceful shutdown, request timeouts, body size limits, security headers (present: verify), CSRF/origin checks (present: add tests).
- Memory poisoning: extend the Integrity lab with 8+ attack classes (override instruction, fake outcome, fake version, tag spoofing, oversized note, unicode/homoglyph smuggling, role injection, delayed "sleeper" note). Each class gets a test and a UI result card. Publish an honest pass/fail table, including attacks that partially succeed. Use `dryRunExtractMemories`/`previewPrompt` to show what Hindsight would have extracted.

### Database and storage
- Decide and document: demo runs in-memory per visitor; Postgres is the operator-mode store. Render free has no persistent disk. Provision a free Neon Postgres for the operator workspace, set `DATABASE_URL` in Render, and run migrations on deploy (`npm run migrate -w server` in the release command).
- Seed script `npm run seed` loading the P1-4 data.
- Add an indexes review (`EXPLAIN` on the three hottest queries), a migration test that applies 001-004 on an empty DB, and a backup/restore note.
- Make CI actually run the Postgres tests (it has a `postgres-schema` job — confirm it runs `test/database.test.ts`); state that they are skipped locally.

## P3: SDLC and repository (days 5-6)
- Add `LICENSE` (MIT), `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, issue and PR templates, `CHANGELOG.md`, root `SECURITY.md`.
- Add Dependabot, CodeQL, secret scanning (gitleaks action); `npm audit` is already in CI.
- CI: build and smoke-run the Docker image, cache npm, upload coverage with a threshold (start at the current level, never lower), Lighthouse CI, and a nightly job that runs `npm run proof` and the experiment against live Hindsight using repo secrets (skipped when secrets are absent).
- Branch protection on main (PR + green CI); preview deploys if Render supports them.
- Tag `v1.0.0` with release notes. Set GitHub description and topics (`hindsight`, `ai-agents`, `incident-response`, `sre`, `agent-memory`, `memory-poisoning`), pin the repo, add a social preview image.
- README restructure: one-line pitch, 60-second GIF/screenshot, live link, "What Hindsight does here" table with per-feature file links, Mermaid architecture diagram, quickstart in 5 commands, honest limitations, links to BAND.md and the experiment.
- Clean the tree: remove `.dm-extract/`, `.exp-fix-extract/`, `demo-mode.zip`, `exp-fix.zip`, and any other scratch; move this plan to `docs/WORK_ORDER.md` (or delete it); run `gitleaks detect` over history.

## P4: pitch support and networking (days 6-7)
Agent drafts structure only; the human writes all personal-voice text.
- `docs/PITCH.md`: 3-minute and 90-second outlines with timestamps, the exact click path, and an "if the demo dies" fallback script.
- Update `docs/JUDGE_QA.md` with answers to: scale (10k incidents, bank-per-tenant), cost per incident, latency, privacy (redaction), why not a database (semantic notes, observations, runbooks), what Hindsight does that SQL cannot, what is simulated, what you would build next, business model, competitors, team/roles.
- Answer these three cold, honestly: "Isn't the ledger doing the work, not Hindsight?" (the ledger is the exact guard; Hindsight supplies recall, observations, runbooks and reflection); "Is the remediation real?" (no, simulated); "What did you find?" (only what the live report shows).
- One-page PDF handout with QR codes (live demo, repo); the human adds team details.
- Human networking list: Hindsight/Vectorize (Slack, GitHub, X), Band, Microsoft Hyderabad hosts, judges' profiles beforehand. Post build updates publicly, tag sponsors, open the cookbook PR, thank organisers.

## Final gate (day 7, then freeze)
- [ ] Render is on the latest `main`, `/api/config` says live Hindsight, `npm run proof` all PASS
- [ ] Incognito phone run of Judge mode completes with no errors
- [ ] Load test passes; kill-switch tested
- [ ] Live experiment report committed (or the claim removed everywhere)
- [ ] BAND.md has real screenshots
- [ ] Demo video recorded from the live site; Plan B laptop tested on a hotspot
- [ ] Content guide deliverables submitted by every member
- [ ] CI green, tag `v1.0.0`, tree clean, no secrets in history
- [ ] Freeze: after this, only production bug fixes

## Appendix: mapping Hindsight features to Relapse surfaces
| Hindsight capability | Client method(s) | Relapse surface |
| --- | --- | --- |
| Feature/version probe | `getVersion` | live badge, `/api/proof`, `npm run proof` |
| Retain / recall / reflect | `retain`, `recall`, `reflect` | engine decisions, Lessons, Reflect panel |
| Consolidated beliefs | `recall(types:['observation'])`, `triggerConsolidation`, `getOperationStatus` | Observations panel, experiment |
| Directives | `createDirective`, `listDirectives` | Settings, decision trace |
| Mental models (runbooks) | `createMentalModel`, `refreshMentalModel`, `getMentalModelHistory` | Hindsight surface, runbook pages |
| Pages / knowledge base | `createPage`, `getPageTree`, `searchPages`, `ingestKnowledgeTexts` | Runbooks tab, docs |
| Entity graph | `listEntities`, `getEntityGraph`, `regenerateEntityObservations` | Memory explorer (graph tab) |
| Bank profile / disposition | `getBankProfile`, `updateBankDisposition`, `setMission` | Settings |
| Knowledge banks / aliases | `createKnowledgeBank`, `createBankAlias` | cross-service transfer |
| Bank templates | `exportBankTemplate`, `importBankTemplate` | `contrib/bank-template.json` |
| Audit / LLM cost | `listAuditLogs`, `llmRequestStats` | Analytics, `docs/BUSINESS.md` |
| Webhooks | `createWebhook`, `listWebhookDeliveries` | optional real-ingest path |
| Introspection | `dryRunExtractMemories`, `previewPrompt` | Integrity lab evidence |
