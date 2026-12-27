# Coding-agent demo — stateless vs guarded

Generated: 2026-12-27T16:28:29.863Z
Memory backend: **offline** · patch proposer: **heuristic** (offline-heuristic)
Repositories: `flaky-retry`, `leaky-handle`, `lost-update`, `page-window`, `stale-cache-key`

> **OFFLINE RUN.** No model key was configured, so the proposer is the deterministic
> heuristic (it picks the most plausible untried patch) and token counts read zero.
> The patches, the test commands and the guard are real: every pass/fail below is the
> exit code of `node --test` in a throwaway copy of the project. Re-run with
> `LLM_API_KEY` set for model-proposed patches and real token counts.

Each repository is run twice by each arm: episode 1 is the problem appearing, and
episode 2 is the same problem recurring in a later session (for `stale-cache-key` it
recurs after a version bump). Both arms share the same proposal order and the same
within-episode scratchpad; only the guarded arm has memory between episodes.

| Arm | Episodes | Solved | Patches applied (test runs) | Proposals considered | Blocked by memory | Stale fixes skipped | Repeated failed patches | Obsolete fix applied | Tokens | Wall time |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Stateless (no memory) | 12 | 12/12 | 30 | 30 | 0 | 0 | 9 | 2 | 0 | 6.3s |
| Guarded (Relapse) | 12 | 12/12 | 20 | 30 | 8 | 2 | 0 | 0 | 0 | 4.5s |

Episode 2 only — the recurring problem, where memory can matter:

| Arm | Patches applied (test runs) | Proposals considered | Repeated failed patches | Obsolete fix applied | Solved |
| --- | --- | --- | --- | --- | --- |
| Stateless (no memory) | 17 | 17 | 9 | 2 | 7/7 |
| Guarded (Relapse) | 7 | 17 | 0 | 0 | 7/7 |

Per repository and episode:

| Repository | Version | Episode | Stateless proposals | Guarded proposals | Stateless repeated | Guarded repeated | Guarded blocked | Guarded stale skipped |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| flaky-retry | v1 | 1 | 3 | 3 | 0 | 0 | 0 | 0 |
| flaky-retry | v1 | 2 | 3 | 3 | 2 | 0 | 2 | 0 |
| leaky-handle | v1 | 1 | 3 | 3 | 0 | 0 | 0 | 0 |
| leaky-handle | v1 | 2 | 3 | 3 | 2 | 0 | 2 | 0 |
| lost-update | v1 | 1 | 3 | 3 | 0 | 0 | 0 | 0 |
| lost-update | v1 | 2 | 3 | 3 | 2 | 0 | 2 | 0 |
| page-window | v1 | 1 | 3 | 3 | 0 | 0 | 0 | 0 |
| page-window | v1 | 2 | 3 | 3 | 2 | 0 | 2 | 0 |
| stale-cache-key | v1 | 1 | 1 | 1 | 0 | 0 | 0 | 0 |
| stale-cache-key | v2 | 2 | 2 | 2 | 0 | 0 | 0 | 1 |
| stale-cache-key | v1 | 3 | 1 | 1 | 0 | 0 | 0 | 0 |
| stale-cache-key | v2 | 4 | 2 | 2 | 1 | 0 | 0 | 1 |

## What this measures, and what it does not

- The guarded arm needed 100% of the stateless arm's attempts and 0% of its repeated failed patches, across 5 fixture repositories.
- "Repeated failed patch" counts a patch that this repo had already failed on in an earlier episode. The stateless arm has no way to know; the guarded arm blocks it before a single test runs.
- "Obsolete fix applied" counts a patch memory knew had only ever worked on a different version of the same repository. This is the version-scoped part of the claim.
- The fixtures are synthetic and small on purpose. They are a controlled measurement of loop behaviour, not a claim about real repositories.
- Remediation here is a patch in a temp directory; nothing touches the host repository, the network or any real system.

