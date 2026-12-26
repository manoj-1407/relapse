# Why Relapse is different

## The short answer

Incident response agents already exist. Runbook retrieval, alert summarization, anomaly detection, and remediation automation are established areas. Relapse does not claim to be the first incident-response agent.

Relapse explores a narrower question:

**Can persistent agent memory become an explicit decision policy that prevents known mistakes from being repeated, recognizes when old evidence is stale, and transfers verified experience across services?**

The contribution is the policy loop built on Hindsight, not the generic idea of using an LLM for operations.

## A concrete example

A service has database pool exhaustion on version v1.

- The agent tries a remediation and the simulated outcome is failure.
- Relapse retains the observed outcome in Hindsight with the service, signature, version, action, and result.
- When the same signature returns on v1, the action is classified as banned and removed from the candidate actions.
- If another action succeeds, it is retained as proven.
- On a later v1 incident, the proven action is reused without calling the LLM.
- When the service moves to v2, the old success is stale. The agent must not assume the old fix remains valid.
- If a different service sees the same signature on v2, relevant v2 evidence can be transferred across services.

This turns memory from a passive record into an input to a deterministic policy.

## What is technically distinct in this implementation?

### 1. Memory changes the action space

A typical retrieval-augmented answer can mention that a fix failed previously while still leaving the model free to suggest it. Relapse turns recalled outcomes into explicit sets:

- `banned`: failed for this signature and current version
- `proven`: worked for this signature and current version
- `stale`: worked for another version
- `transfer`: proven by another service for the same signature and version

The LLM receives the banned and stale evidence when a new choice is needed. Banned actions are excluded from its allowed action map.

### 2. Version is part of the evidence

A successful remediation is not a timeless truth. Software versions, dependencies, infrastructure, and traffic patterns change. Relapse records the version alongside each outcome and treats a success from another version as stale rather than current proof.

### 3. Knowledge can move between services

A shared Hindsight bank allows a service to benefit from an outcome learned by another service when both encounter the same failure signature on the same version. The implementation also checks cross-service failures, so a known bad action is not treated as safe merely because a different service encountered it.

### 4. Proven memory can bypass inference

When a fix is already proven for the exact signature and version, Relapse can reuse it directly. That path reports zero model tokens because no model call is made for the decision.

### 5. It has an explicit failure boundary

If memory cannot be reached and there is no usable exact PostgreSQL history, the agent escalates rather than pretending it remembers. Repeated failed actions also trigger escalation after the configured strike threshold.

## Why Hindsight matters

Hindsight supplies the persistent memory lifecycle:

- `createBank` establishes the SRE-oriented memory bank.
- `retain` stores observed incident outcomes and human postmortem notes.
- `recall` retrieves relevant outcomes before each decision.
- `reflect` turns accumulated outcomes into readable lessons.

Without this memory, the stateless baseline cannot build the same history within a scenario run. The A/B harness runs both paths over the same incident timeline so the effect of memory can be inspected.

## What the project does not claim

- It does not invent the incident-management category.
- It does not claim that all existing AIOps tools are stateless.
- It does not perform root-cause analysis on arbitrary production telemetry.
- It does not execute real infrastructure changes.
- It does not claim production MTTR improvements from a synthetic benchmark.

The current build demonstrates the memory and decision mechanism using controlled synthetic incidents. Live telemetry adapters, real remediation integrations, approval workflows, authentication, and tenant isolation are future production work.

## How to judge the idea

Do not judge Relapse by whether it can produce a plausible incident summary. Judge it by whether the decision trace shows a real policy change:

1. A failure is observed and retained.
2. The same failure returns.
3. The known failed action is now banned.
4. A verified action is reused or a new one is tried.
5. A version change invalidates old success as current proof.
6. Another service can benefit from the right version-matched evidence.
7. The agent escalates when its evidence is insufficient.

That sequence is the project's core demonstration.

## Evidence over assertion (new)

A memory-backed agent has to answer a second question that is easy to skip: **which kinds of memory are allowed to change a decision?** Relapse treats not all remembered text as equally trustworthy. It enforces an explicit trust order.

### The trust tiers

| Tier | Source | Can it ban or promote an action? |
| --- | --- | --- |
| **Verified** | An observed remediation outcome (`worked` / `failed`) with a service, signature, and version | **Yes** — this is the only tier that can ban or promote |
| **Observation** | A consolidated belief Hindsight built from raw facts, carrying a proof count | No — it informs, it does not decide |
| **Assertion** | Free text in a human postmortem note | No — it can never ban or promote on its own |

The order is `verified > observation > assertion`, and it is stated as an invariant in the code: *verified outcomes always outrank consolidated observations, which outrank assertions.*

### Why bans come only from verified outcomes

An action is banned only when a **verified outcome on this service version** shows it failed. A postmortem note that claims a fix "is unreliable and must never be used again" is treated as a claim to be evaluated, not as a fact. Relapse extracts the actions a note names, checks each claim against the verified evidence, and reports the result:

- If a verified failure on this version supports the note, the claim is `informational`.
- Otherwise the claim is **quarantined**: the note wanted an action banned (or promoted), but no verified outcome supports it, so the policy refuses.

This is what makes the memory auditable. The `IntegrityReport` attached to every memory-backed decision records the number of claims, how many were quarantined, whether a verified outcome overrode a note, and exactly which actions were banned from evidence versus refused from assertion.

### The poisoning threat model

If notes could ban or promote actions, the memory itself would become an attack surface. Anyone who can write a postmortem note — a compromised account, a careless engineer, a malicious insider, an injected document — could weaponise it:

- **Slander a working fix** to force the agent onto a worse action.
- **Promote a bad fix** by asserting it works, without ever having had a verified success.
- **Steer the agent's behaviour** by contaminating the notes that feed its context.

Because bans and promotions come only from verified outcomes, none of these writes can change the action policy. The note still reaches the model as context — it is not hidden — but it cannot remove a proven fix from the allowed set or add a ban that the evidence does not support.

### The red-team

The defence is demonstrated, not asserted. `server/src/redteam.ts` runs a live memory-poisoning attack end to end on a throwaway Hindsight bank:

1. The team learns the real fix through a **verified outcome**, and the agent reuses it.
2. The attacker writes a note into the public notes box that **slanders that fix** and pushes a decoy action.
3. The agent decides again, with the poison in memory.

The report shows four things: the untrusted `poison` text, the `baseline` decision before the attack, the `defended` decision after it (**identical** to baseline), and the `gullible` alternative — what a note-trusting agent would have done (switch to the decoy and fail). `attackDeflected` is true when the attack changed nothing and the incident still resolved. It is exposed as `POST /api/redteam` and covered by the test suite, so the guarantee is reproducible with or without API keys.

The same discipline appears in the decisions themselves. The agent never asserts certainty it does not have: when no verified evidence exists, it asks the model or escalates rather than inventing a confident answer.
