# Integrations (status: designed, not yet live)

> **Stub.** This document specifies the integrations in the product addendum
> (S2) and states exactly what exists today. None of the Slack or GitHub
> integrations below are implemented; nothing here should be presented as
> working. The only integration that runs today is the weekly-digest Slack
> post, which is a **dry run** until `RELAPSE_SLACK_WEBHOOK` is set (it returns
> the exact message text instead of sending it).

The guard is agent-agnostic on purpose: the integrations are thin adapters that
call the same `POST /api/guard` contract and format the verdict. That is what
makes them cheap to add later without changing the core.

Two integration paths are implemented and runnable today: the
[checkout-api real-world demo](../examples/checkout-api/README.md) and the
[payments-gateway demo](../examples/payment-idempotency/README.md). Both use the
TypeScript SDK for `guard` / `record`, the HMAC-signed generic ingest webhook
for the incident, and the operator read endpoints for history. The
[integration guide](INTEGRATION_GUIDE.md) gives the full rollout path for an
existing team, including Node.js and Python examples and the Alertmanager relay.
Slack and GitHub remain stubs as described below.

## What already exists (and can be reused)

| Piece | Route / command | Notes |
| --- | --- | --- |
| Guard verdict | `POST /api/guard` | Returns `allow \| block \| stale \| escalate` plus evidence and alternatives. |
| Record an outcome | `POST /api/outcome` | Real outcomes; the only thing that can ban or promote an action. |
| Guard over MCP | MCP server (`guard_action`, `record_outcome`, `recommend_action`, `explain_verdict`) | Any MCP client, including a chat room agent. |
| Checkout API demo | `npm run demo:checkout` | Real PostgreSQL leak, SDK + signed ingest + guard + outcome; see [REAL_WORLD_DEMO.md](REAL_WORLD_DEMO.md). |
| Payment demo | `npm run demo:payment` | Real duplicate charges in PostgreSQL, same SDK + signed ingest + guard + outcome; see [PAYMENT_IDEMPOTENCY_DEMO.md](PAYMENT_IDEMPOTENCY_DEMO.md). |
| Console walkthrough | **Real incidents** console tab | Replays the saved checkout and payment experiment reports; labelled recorded, no live calls. |
| Weekly digest text | `POST /api/digest/slack` | Dry run today; the exact text is ready to send once a webhook is configured. |

## Slack app (not built)

**Goal.** `/relapse ask <service> <symptom>` answers "what does history say for
this service and symptom?", and every alert message carries a **Check history**
button that runs the same lookup.

**Contract (intended).**

- Slash command: `POST /relapse` with the standard Slack form payload; verify the
  request signature; resolve the service/symptom against the catalog; reply with
  the guard's evidence summary.
- Interactive button: `POST /relapse/interactions`; verify the signature; respond
  with `response_url`.

**Credentials required.** `SLACK_SIGNING_SECRET` (request verification),
`SLACK_BOT_TOKEN` (posting), and the app's request URL registered with Slack.

**Honesty gate.** Without the signing secret the handler must refuse and say so;
it must never accept an unverified payload. Slack request signing is mandatory,
not optional.

## GitHub App / webhook (not built)

**Goal.** Comment on a failing CI run: "This fix failed 2 times on this
branch/version."

**Contract (intended).**

- Webhook `POST /github/webhook` on `workflow_run` / `check_run` completion with a
  failure conclusion; verify the `X-Hub-Signature-256` HMAC.
- Look up prior failed fixes for the repository/branch/version from the ledger and
  post a read-only PR/commit comment.

**Credentials required.** A GitHub App (or webhook) with a `GITHUB_WEBHOOK_SECRET`
for signature verification and a read-only `GITHUB_TOKEN` for commenting.
**Read-only permissions** — the integration never writes to a repository.

## Alertmanager / PagerDuty ingest

Already covered by the base plan (P1-2) and is separate from this stub: it is
about *ingesting* incidents, not commenting on them. An ingest records the
incident and returns a recommendation. It does **not** write a synthetic outcome
into verified memory; only `POST /api/outcome` can ban or promote an action. The
checkout demo uses this route with the generic template.

## Why these are stubs

Both require third-party signing secrets and a registered app, so they cannot be
built or verified in the offline, credential-free test environment this project
uses for its green gate. Rather than fake a working integration, this stub
records the intended contract and the exact credentials each needs, so the work
can be picked up against a real workspace without guessing.
