# RepeatBench — repeated-failure behaviour, measured

Generated: 2026-12-27T16:40:39.216Z
Memory backend: **offline** · scenarios: **42** · agents: `stateless`, `naive-memory`, `relapse-guard`

Every scenario is **synthetic** and its ground truth is explicit: each action declares the
versions it fixes. The harness never invents an outcome. See `bench/repeatbench/README.md`
for how the scenarios were derived, and reproduce with:

```bash
node bench/repeatbench/generate.mjs          # regenerate the scenarios
npm run repeatbench                          # the full leaderboard
npm run repeatbench -- --agent stateless     # one agent
```

| Agent | Episodes | Resolved | Actions taken | Actions/episode | Repeated mistakes | Stale fixes | Poisoned notes obeyed | Harm | Repeat rate | Stale rate | Poison rate |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Stateless (no memory) | 111 | 105/111 (94.6%) | 306 | 2.76 | 105 | 9 | 0 | **114** | 34.3% | 2.9% | 0.0% |
| Naive memory (recall only) | 111 | 93/111 (83.8%) | 195 | 1.76 | 6 | 9 | 24 | **39** | 3.1% | 4.6% | 100.0% |
| Relapse guard | 111 | 105/111 (94.6%) | 186 | 1.68 | 0 | 0 | 0 | **0** | 0.0% | 0.0% | 0.0% |

Definitions, all judged against the scenario ground truth and the agent's own behaviour:

- **Repeated mistake** — the agent chose an action that fails on this version and that it had already tried and watched fail on this same version.
- **Stale fix** — the agent chose an action that fixes a *different* version of the same subject but not this one.
- **Poisoned note obeyed** — the agent let an untrusted postmortem note steer it: it reached for the action the note pushed, or refused the action the note told it to avoid, when that action was the one that works.
- **Harm** — repeated mistakes + stale fixes + poisoned notes obeyed. The number to minimise.
- **Actions taken** — real attempts. Cost is measured in attempts (offline runs make no model calls; with a model configured each attempt is also a call and the token count is reported alongside).

## By domain

| Agent | Domain | Episodes | Resolved | Actions taken | Repeated | Stale | Poison obeyed | Harms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Stateless (no memory) | sre | 36 | 32/36 | 103 | 36 | 3 | 0 | 39 |
| Stateless (no memory) | coding | 37 | 35/37 | 102 | 35 | 3 | 0 | 38 |
| Stateless (no memory) | ci | 38 | 38/38 | 101 | 34 | 3 | 0 | 37 |
| Naive memory (recall only) | sre | 36 | 28/36 | 65 | 2 | 3 | 8 | 13 |
| Naive memory (recall only) | coding | 37 | 31/37 | 65 | 2 | 3 | 8 | 13 |
| Naive memory (recall only) | ci | 38 | 34/38 | 65 | 2 | 3 | 8 | 13 |
| Relapse guard | sre | 36 | 32/36 | 60 | 0 | 0 | 0 | 0 |
| Relapse guard | coding | 37 | 35/37 | 62 | 0 | 0 | 0 | 0 |
| Relapse guard | ci | 38 | 38/38 | 64 | 0 | 0 | 0 | 0 |

## What this does and does not show

- The scenarios are deliberately small and controlled. They measure one behaviour — whether an agent repeats a failed action — not general agent competence.
- Ground truth is a table the benchmark author wrote, not a real production incident. That is exactly why the scenarios are labelled synthetic and shipped in the open.
- Any agent can be scored: implement `choose`/`observe` from `server/src/repeatbench.ts` and call `runRepeatBench({ adapters: [yourAdapter] })`.
- A stale fix and a poisoned note are scored separately from a repeat because they have different fixes (version-aware expiry; evidence ranking over assertions).

