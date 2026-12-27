# Agent Guard — reference

The guard is Relapse's headline surface: **any** agent (SRE, coding, CI) calls one
endpoint before it acts and gets back an enforceable verdict, with provenance.
Memory in, an allowed-action set out.

This document is the contract reference. It is exercised by
[`server/test/guard-api.test.ts`](../server/test/guard-api.test.ts) and
[`server/test/mcp.test.ts`](../server/test/mcp.test.ts).

## `POST /api/guard`

Ask whether a proposed action may run, here, on this version.

```json
{
  "domain": "sre",
  "subject": "checkout-api",
  "context": { "version": "v2", "signature": "db-pool-exhaustion" },
  "proposedAction": "raise_pool_size"
}
```

`domain` is one of `sre`, `coding`, `ci` (or a domain the policy file defines).

### Response

```json
{
  "verdict": "block",
  "action": "raise_pool_size",
  "subject": "checkout-api",
  "version": "v2",
  "reason": "raise_pool_size failed on checkout-api v2 for db-pool-exhaustion",
  "evidence": [
    { "id": "mem_12", "class": "verified", "text": "…", "version": "v2", "at": "2026-…" }
  ],
  "alternatives": ["restart_pods"],
  "memoryMode": "hindsight",
  "requestId": "…"
}
```

| Verdict | Meaning |
| --- | --- |
| `allow` | No retained evidence forbids the action; it may run. |
| `block` | A verified outcome says this action **failed** on this signature and version. |
| `stale` | The action worked only on a **different** version; the proof does not carry over. |
| `escalate` | The strike limit was reached, no valid action remains, or memory is unavailable. A human is needed. |

An `escalate` verdict is queued for a human (see the approval queue); the request
is not forgotten.

### Evidence classes and trust order

Evidence arrives in three classes and is ranked, never treated as equal:

1. **verified** — a retained outcome (`worked`/`failed`) on a specific version.
   Only verified evidence can ban or promote an action.
2. **observation** — a consolidated belief Hindsight built from raw facts.
3. **assertion** — a human postmortem note or an operator decision. It informs the
   decision but **cannot** ban or promote an action on its own.

`alternatives` lists actions verified to work on this exact version, best-first,
and never includes the proposed action.

## `POST /api/outcome`

Record what actually happened after a guarded action ran. This is the half that
teaches the guard: the next `guard_action` can then block or promote the action.

```json
{
  "domain": "sre",
  "subject": "checkout-api",
  "context": { "version": "v2", "signature": "db-pool-exhaustion" },
  "action": "restart_pods",
  "outcome": "worked",
  "note": "optional; redacted and stored as an assertion"
}
```

## MCP server

Relapse exposes the same contract as an MCP server (`server/src/mcp.ts`, run with
`npm run mcp`): `guard_action`, `record_outcome`, `recommend_action`,
`explain_verdict`. See [Band](BAND.md) for the tool table and a worked call.

## SDK and examples

- **TypeScript SDK** — [`packages/sdk`](../packages/sdk/src/index.ts):
  `new RelapseClient({ baseUrl }).guard(request)` and `.record(outcome)`, plus
  `guardOrThrow()` which throws `GuardBlockedError` on a `block` or `escalate`.
- **Python example** — [`examples/guard-python/guard_example.py`](../examples/guard-python/guard_example.py),
  standard library only.

Point the SDK at the server's base URL (the README notes the dev API URL). In a
deployment that is not in public demo mode, sign in first so the session cookie
travels with each call.

## What the guard is not

It does not execute actions and does not call a model to reach a verdict. It reads
retained outcomes and policy and returns a decision; the caller decides whether to
obey it. Coverage of the verdicts is in
[`server/test/guard.test.ts`](../server/test/guard.test.ts) and
[`server/test/guard-api.test.ts`](../server/test/guard-api.test.ts).
