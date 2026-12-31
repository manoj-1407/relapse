# payments-gateway duplicate-charge demo

A runnable payment service with a **real duplicate-charge bug in PostgreSQL**, connected to Relapse through the shipped SDK and the generic alert-ingest webhook. It is the second practical scenario, after the [checkout-api demo](../checkout-api/README.md).

The demo shows a different failure type and a different fix from the checkout case:

1. A customer pays. The card processor authorizes the charge, but the response times out. The client retries with the same idempotency key.
2. The buggy handler creates and authorizes a second charge, so the customer is charged twice.
3. Relapse ingests the incident (signed webhook). Agent Guard allows `restart_service` on the first occurrence. The restart clears in-flight state and the next retry duplicates the charge again.
4. The verified failed outcome is recorded, so Agent Guard blocks `restart_service` on recurrence.
5. The worker finds duplicate rows in the `charges` table, deploys the idempotent build, verifies it, and reuses the proven fix after a later rollback.

A stateless baseline (restart first, no memory) runs the same three incidents for comparison.

Full write-up, measured results and boundaries: [docs/PAYMENT_IDEMPOTENCY_DEMO.md](../../docs/PAYMENT_IDEMPOTENCY_DEMO.md).

## Run it

```bash
npm ci
npm run demo:payment
```

That command:

- starts an embedded PostgreSQL cluster on `127.0.0.1:55442` (database `payment_demo`, removed on exit);
- starts an ephemeral Relapse API on `127.0.0.1:8789` (offline memory adapter, operator login);
- runs the stateless arm and the Relapse arm;
- prints the comparison, measured call latency and 17 checks; exits 0 only if every check passes.

Options:

```bash
# Use a running Relapse server (local dev server or the live deployment)
npm run demo:payment -- --base https://relapse-k19v.onrender.com

# Write the full JSON run report
npm run demo:payment -- --report docs/experiments/payment-demo-2026-12-31-local.json
```

Environment variables:

| Variable | Purpose |
| --- | --- |
| `RELAPSE_URL` | Base URL of a running Relapse server (same as `--base`). |
| `RELAPSE_EMAIL`, `RELAPSE_PASSWORD` | Operator login. Without them the demo uses the public-demo visitor sandbox. |
| `RELAPSE_INGEST_SECRET` | Shared secret used to HMAC-sign the ingest webhook. |
| `DEMO_DATABASE_URL` | Use an existing PostgreSQL database instead of the embedded one. |
| `DEMO_PG_PORT` | Embedded PostgreSQL port (default `55442`). |
| `DEMO_RELAPSE_PORT` | Ephemeral Relapse API port (default `8789`). |

The live run needs the `duplicate-charge` signature in the deployed catalog. Production commit `737da6b` predates it, so the live run returns 422 until this branch is merged and deployed.

## What is inside

| File | Role |
| --- | --- |
| `payment-service.mjs` | The payment service: real `charges` and `processor_authorizations` tables, the intentional duplicate-charge bug, `restart`, `deploy({ mode })`, `inspectDuplicates`, `inspectOrders`, and a local HTTP server. |
| `run.mjs` | Runs both arms and the checks; writes the JSON report. It reuses `../checkout-api/postgres-env.mjs` and `../checkout-api/relapse.mjs`. |

### Run the service on its own

```bash
node examples/payment-idempotency/payment-service.mjs
# payments-gateway demo on http://127.0.0.1:8790 (local isolated reproduction only)

curl -s -X POST http://127.0.0.1:8790/pay -H 'content-type: application/json' -d '{"orderId":"order-1","idempotencyKey":"pay-order-1","amountCents":2500}'   # 504 timeout after authorization
curl -s -X POST http://127.0.0.1:8790/pay -H 'content-type: application/json' -d '{"orderId":"order-1","idempotencyKey":"pay-order-1","amountCents":2500}'   # 200, but a second charge was created
curl -s http://127.0.0.1:8790/diagnostics   # real duplicate rows for order-1
curl -s -X POST http://127.0.0.1:8790/admin/restart        # recreates the pool (bug remains)
curl -s -X POST http://127.0.0.1:8790/admin/deploy -H 'content-type: application/json' -d '{"mode":"fixed"}'
```

The HTTP server binds to `127.0.0.1` only and has no authentication. It is a local reproduction, not a deployable payment service.

## Connect an existing payment service

Use the same two-call integration as the checkout example: `guard()` before a risky action, `record()` after your own verification. See the [integration guide](../../docs/INTEGRATION_GUIDE.md) for the full workflow.

```js
const request = {
  domain: 'sre',
  subject: 'payments-gateway',
  context: { version: process.env.RELEASE_VERSION, signature: 'duplicate-charge', env: 'nonprod' },
  proposedAction: 'restart_service',
};
const verdict = await relapse.guard(request);
```

An ingest records the incident and returns a recommendation. It does **not** write a synthetic outcome into verified memory. Only `POST /api/outcome` can ban or promote an action.

## Boundaries

- **Controlled real reproduction.** Real PostgreSQL, real charge rows, real processor-authorization rows, real buggy and fixed builds. The service runs only in an isolated local environment.
- **Not a real card processor.** The processor is a small class in this demo with its own PostgreSQL table. No network, no money, no customer data.
- **No infrastructure remediation.** Relapse never executes actions. The demo's worker acts only on its own local service. With `env: 'prod'`, the shipped policy escalates to the human approval queue.
- **No customer adoption claimed.** This is a product demonstration and a controlled evaluation.
