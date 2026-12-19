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
