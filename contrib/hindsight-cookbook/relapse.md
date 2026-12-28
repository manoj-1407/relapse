# Outcome memory with version scope and evidence ranking

_Contributed from [Relapse](https://github.com/manoj-1407/relapse), an on-call SRE agent built on Hindsight._

## The problem

Give an agent a memory and it will happily recall *that a fix worked* — and then propose
that fix on a service version where it has never been tried, or where it already failed.
A single undifferentiated memory of "restarts fixed this" is worse than no memory at all:
it launders a stale success into confident advice.

Three concrete failure modes show up the moment you keep remediation outcomes in memory:

1. **Version conflation.** `raise_pool_size` fixed `db-pool-exhaustion` on `v1` and failed
   on `v2`. A memory that stores only "the fix" cannot tell those apart.
2. **Assertion laundering.** A postmortem note says "never restart pods again". A naive
   memory treats that human assertion with the same weight as a *verified* outcome.
3. **Evidence starvation.** The agent recalls a fix, but not the reason it believed it —
   so it cannot tell a one-off success from a three-strike pattern.

This cookbook shows the small set of disciplines that fix all three, and a runnable
example you can point at a real Hindsight bank.

## The pattern

### 1. Every experience carries its scope: service · signature · version · action

Retain with structured metadata **and** tags, so recall can filter before the model ever
sees the text:

```ts
await memory.retain(bank, `On ${service} ${version}, for '${signature}', the action ${action} ${outcome}.`, {
  tags: [`service:${service}`, `sig:${signature}`, `version:${version}`, `action:${action}`, `outcome:${outcome}`, 'kind:outcome'],
  metadata: { kind: 'outcome', service, signature, version, action, outcome, at: new Date().toISOString() },
  context: 'verified incident outcome',
});
```

The tag is what makes a version-scoped recall possible:

```ts
const evidence = await memory.recall(bank, `${signature} on ${service}`, {
  tags: [`version:${version}`, `sig:${signature}`],
});
```

### 2. Scope consolidation per version

Hindsight's consolidator turns raw facts into beliefs (observations). Left unscoped it will
happily merge a `v1` failure and a `v2` success of the *same action* into one belief. Pass an
observation scope that includes the version so a belief can never span versions:

```ts
await memory.retain(bank, text, {
  tags: [...],
  observationScopes: [[`service:${service}`, `sig:${signature}`, `version:${version}`]],
});
```

> The decision layer is already version-safe in Relapse (a ban comes only from a verified
> outcome on the exact version), but scoping consolidation keeps the *advisory* layer — the
> text the model reads — from drifting. See
> [`docs/experiments/hindsight-version-conflation-offline.md`](../../docs/experiments/hindsight-version-conflation-offline.md)
> for the offline reproduction, and run it live with `npm run experiment`.

### 3. Rank evidence: outcomes > observations > assertions

Not all memory is equal. Relapse enforces a strict trust order:

| Tier | Source | May it ban or promote an action? |
| --- | --- | --- |
| 1. Verified outcome | `retain` of an observed result | **Yes** |
| 2. Consolidated observation | Hindsight beliefs, with a proof count | Advisory only |
| 3. Assertion | A human postmortem note (`reflect`/`retain` as `kind:note`) | **No** |

An operator note can inform a decision but can never, on its own, remove an action from the
candidate set. This is what stops a wrong or poisoned note from changing behaviour. Relapse
proves it in `POST /api/redteam`: a note that slanders a working fix is refused, and the
decision is unchanged.

```ts
const outcomes = raw.filter((m) => m.kind === 'outcome');
const beliefs = raw.filter((m) => m.kind === 'observation');
const notes = raw.filter((m) => m.kind === 'note');

const banned = outcomes.filter((m) => m.outcome === 'failed' && m.version === current);
const proven = outcomes.filter((m) => m.outcome === 'worked' && m.version === current);
// beliefs inform the prompt; notes never mutate `banned` or `proven`.
```

### 4. Let memory change the *decision*, not just the prompt

The payoff is not a longer context window. It is a shorter decision path:

- a **proven** action on this exact version is reused with **zero model tokens**;
- a **failed** action on this exact version is removed from the candidate set;
- a **stale** success (another version) is demoted;
- a fix proven elsewhere for the same signature+version **transfers** as cross-service knowledge;
- when evidence runs out, the agent **escalates** instead of guessing.

## Runnable example

[`example.ts`](example.ts) runs the whole loop against a real bank:

```bash
HINDSIGHT_API_KEY=... npx tsx contrib/hindsight-cookbook/example.ts
```

It retains three `v1` failures and three `v2` successes of the same action on the same
signature, then shows that a `v1`-scoped recall returns the failures and **not** the `v2`
successes. It refuses to run without a key, because the whole point is Hindsight.

## Reuse this bank setup

Relapse's bank mission, disposition and directives are captured as a Hindsight bank
template. Regenerate the real manifest from a live bank with:

```bash
HINDSIGHT_API_KEY=... npm run bank-template     # writes contrib/bank-template.json
```

The script validates the export against `GET /v1/bank-template-schema` before writing it,
then you can import it into another bank with the manifest endpoint
(`POST /v1/default/banks/{bank_id}/import`). See
[`contrib/README.md`](../README.md) for the exact steps.
