> **OFFLINE MIRROR, NOT HINDSIGHT.** This report was produced by the deterministic offline
> memory adapter, not by Hindsight. It is a reproducible control, not evidence of Hindsight
> behaviour. Run `HINDSIGHT_API_KEY=... npm run experiment` for a live report.

# Hindsight experiment: does consolidated memory conflate service versions?

_Generated 2026-12-27T14:45:58.565Z · backend: offline_

## Question

When the same remediation action failed on one service version and worked on another,
does observation consolidation merge the two into one belief — and does version-scoped
retention prevent it?

## Method

Seed two isolated banks with identical contradicted evidence on `checkout-api` / `db-pool-exhaustion` / `raise_pool_size`:

- `v1`: the action **failed** 3×
- `v2`: the action **worked** 3×

Control bank retains with no version tag and merges the observation scope across versions.
Scoped bank retains with a `version:` tag and a per-version observation scope.

## Result

| Bank | Beliefs | Merged across versions | Spans v1+v2 | v1 query leaks v2 | v1 bans action |
|---|---|---|---|---|---|
| control (no version scope) | 2 | 0 | 0 | 0 | yes |
| scoped (version-tagged) | 2 | 0 | 0 | 0 | yes |

## Reading

- **Control bank stayed clean** on this backend (offline): 2 belief(s), none spanning versions.
- **Scoped bank is safe.** No belief spans versions, and a v1-only query returned no v2 evidence.
- **The decision layer is version-safe regardless.** Relapse bans an action only from a verified outcome on the exact version, so the exact ledger never conflates. Version scoping protects the *advisory* observation layer from drifting.

## Takeaway

> Store the version on every experience and scope consolidation per version. Raw outcomes
> are already version-safe in Relapse; version scoping keeps the consolidated-belief layer
> (the part the model reads) from merging a success on one version with a failure on another.

## Reproduce

```bash
npm run experiment                       # offline mirror (deterministic control)
HINDSIGHT_API_KEY=... npm run experiment # real Hindsight consolidation
```