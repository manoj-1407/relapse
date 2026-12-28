# Relapse v3: from demo to product (addendum to WORK_ORDER.md)

Follow every rule at the top of WORK_ORDER.md (no fabricated results, label offline vs live, one task per commit, green gate). This file adds scope. Build order is H1, H2, H3 first (headline bets), then S1-S7.

## Positioning (use this wording in README, landing page, pitch)
Working name: keep Relapse. Tagline: "Scar tissue for AI agents."
One line: Agents repeat failed actions. Relapse remembers which actions failed, on which version, with proof, and blocks them before they run.

Why this is not "another memory layer":
- Memory layers (Hindsight, Mem0, Zep, Letta) store and recall. They do not decide what an agent is *allowed* to do. Relapse is the policy layer on top of Hindsight: memory in, enforceable action constraints out, with provenance.
- Incident tools (PagerDuty, incident.io, Rootly, Datadog, Azure SRE Agent) use past incidents to *suggest*. Relapse *enforces* "this failed here, do not run it again" and expires beliefs when the version changes.
- It is agent-agnostic: any agent (SRE, coding, CI, support) calls one guard API.
Never claim nobody else has incident memory. Claim the narrow thing: enforced negative memory with version-aware expiry and evidence ranking.

## H1. Agent Guard: API, MCP server, SDK (headline bet 1)
Core contract, used everywhere:
```
POST /api/guard
{ "domain": "sre|coding|ci", "subject": "checkout-api", "context": { "version": "v2.3", "signature": "db-pool-exhaustion" },
  "proposedAction": "raise_pool_size" }
-> { "verdict": "allow|block|stale|escalate", "reason": "...", "evidence": [ { "id", "class": "verified|observation|assertion", "text", "version", "at" } ],
     "alternatives": ["rollback_deploy"], "requestId": "..." }
POST /api/outcome { domain, subject, context, action, outcome: "worked|failed", note? }
```
- Implement on top of the existing judge/ledger/Hindsight recall. Same trust order: verified outcome > observation > assertion.
- MCP server (official MCP SDK, stdio + streamable HTTP): tools `guard_action`, `record_outcome`, `recommend_action`, `explain_verdict`. Tests with an MCP client. Document setup for Claude Code, Cursor, Trae and Band agents.
- TypeScript SDK package in `packages/sdk` (`guard()`, `record()`), plus a 10-line Python example in `examples/`.
- Done when: an external script that knows nothing about Relapse's UI can guard and record, and the Integrity lab attacks also run against `/api/guard`.

## H2. Real coding-agent demo, not a simulator (headline bet 2)
This removes the biggest weakness ("remediation is simulated") and speaks to a room of developers and to Band.
- `examples/coding-agent/`: a small agent loop (LLM proposes a patch, runs the project's real test command in a temp directory, records pass/fail). Toy repos in `examples/coding-agent/repos/` (5+) where the obvious fix is wrong, a second plausible fix is wrong, and the third works; one repo where a fix that worked on v1 breaks on v2.
- Run each repo twice: with Relapse guard (calls `/api/guard`, records real test outcomes) and without. Measure real attempts-to-green, tokens, wall time, repeated failed patches. Print a table.
- Safety: temp directories only, command allowlist, timeouts, no network, never touches the host repo.
- UI: a "Coding agent" page in the console that streams the run (SSE), showing each attempt, the guard verdict and the evidence.
- Results go to `docs/experiments/coding-agent-<date>.md` only from real runs, with model, date and N. If the guard does not help in some repos, report that.
- Done when: `npm run demo:coding` runs end to end with live keys and the page replays the recorded run when keys are absent (clearly labelled "recorded").

## H3. RepeatBench: an open benchmark for repeated-failure behaviour (headline bet 3; the contribution to the hackathon and to Hindsight)
- `bench/repeatbench/`: 40+ scenarios (SRE, coding, CI) as JSON: sequence of tasks, which actions fail on which version, what the ground truth is. Clearly labelled synthetic; document how they were derived.
- Harness that runs any agent through a simple adapter interface and scores: repeated-mistake rate, attempts-to-resolution, stale-belief errors, poisoned-note susceptibility, cost.
- Baselines: stateless, naive memory (recall only), Relapse guard. Publish the leaderboard as a static page on the site, with the exact commands to reproduce.
- Done when: a judge can clone, run `npm run repeatbench -- --agent stateless` and get the same table.

## S1. Counterfactual replay on your own incident history (the startup business case)
- Import page: upload CSV/JSON (PagerDuty/Opsgenie/Jira export shapes, plus a generic template). Parse, redact (P0-5), map to incidents.
- Replay chronologically through the guard. Report: repeated failed fixes that would have been blocked, estimated engineer-hours saved using *user-supplied* hourly cost and minutes-per-attempt, with every assumption editable and shown.
- Export a one-page PDF/markdown report. This is the sales artifact. Sample dataset included.

## S2. Integrations people actually use
- Slack app: `/relapse ask <service> <symptom>` and a button on alert messages ("Check history"). Use signed requests, Bolt or plain fetch.
- GitHub: a webhook/GitHub App comment on failing CI runs: "This fix failed 2 times on this branch/version." Read-only permissions.
- Alertmanager/PagerDuty ingest (already in WORK_ORDER P1-2).

## S3. Policy as code and human approval
- `relapse.policy.yaml`: per-domain rules (never auto-run in prod, require approval over blast radius N, max strikes, allowed actions, TTL). Validate with Zod, show the active policy in Settings, unit-test every rule.
- Approval queue page: pending escalations, approve/deny with reason; decision and approver become evidence.

## S4. Memory lifecycle (what makes it trustworthy over months)
- Decay/expiry: verified beliefs older than N days or older than the last deploy are marked `unverified`; the UI shows a "re-verify" action.
- Contradiction view: when a fix worked and failed on the same version, flag it, do not hide it.
- Provenance on everything: who/what recorded it, source (agent, human, ingest), redaction count.

## S5. Voice notes (answers the dictation-style memory idea, cheap to build)
- Hands-free postmortem capture in the browser using the Web Speech API where available, with a clear fallback message when it is not. Transcript passes through redaction and the trust classifier as an *assertion* before storage.
- Do not call this a differentiator; it is a convenience that fits on-call.

## S6. Memory firewall as a feature of its own
- `POST /api/firewall/scan`: scores any note or tool output for instruction injection, fake outcome claims, tag spoofing, homoglyph/unicode tricks, oversized content. Return class and reasons. This reuses the Integrity lab attack classes. Show it on the landing page as "Scan before you store."

## S7. Insight and reporting
- Weekly digest (markdown, optional Slack post): repeat mistakes prevented, top failing actions, fixes gone stale after deploys, services with no verified runbook.
- Service reliability scorecard page. Every number from real counters.

## Startup narrative (write into docs/BUSINESS.md; mark market claims "verify before quoting")
- Customer: teams running AI agents that take actions (coding agents, SRE agents, CI automations).
- Pain: loops and repeated failed actions burn tokens, time and sometimes production.
- Wedge: free open-source guard + MCP; paid hosted team memory (shared bank, policy, approvals, audit, replay reports).
- Pricing idea: per agent or per service per month; free for solo.
- Why Hindsight: Relapse makes every guarded action a Hindsight retain/recall, so it grows sponsor usage; offer a bank template and cookbook.
- Moat: policy semantics, benchmark, integrations, accumulated outcome data per team.
- Honest risks: platforms can copy it; value depends on action volume; LLM cost; need real customer validation (list 5 teams to interview).

## Cuts to make room
- Do not build more console pages. Add the guard/coding-agent/replay surfaces inside existing pages or as tabs.
- Drop decorative work (PhysicsField polish) until H1-H3 are done.

## Final gate additions
- [x] `/api/guard` and MCP tools tested and documented — docs/GUARD.md + docs/BAND.md; `server/test/guard-api.test.ts`, `server/test/mcp.test.ts`
- [ ] Coding-agent demo run live at least once, results committed with date and model — **BLOCKED: needs a model key (`LLM_API_KEY`).** The committed run (`docs/experiments/coding-agent-2026-12-27.md`) is the offline heuristic run and is labelled as such; do not fabricate a live one. Re-run with a key set.
- [x] RepeatBench reproducible from a clean clone — `npm run repeatbench` → `docs/experiments/repeatbench-latest.json`
- [x] Replay report generated from the sample dataset
- [x] README states what is simulated and what is real, per feature — the "What is real and what is simulated, per feature" table

