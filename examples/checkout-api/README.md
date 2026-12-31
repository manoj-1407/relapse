# checkout-api real-world demo

A runnable e-commerce checkout API with a **real PostgreSQL connection leak**, connected to Relapse through the shipped SDK and the generic alert-ingest webhook.

The demo shows one complete operational use case:

1. Checkout requests time out during peak traffic because expired-discount checkouts hold every database connection.
2. Relapse ingests the incident (signed webhook) and records it in the operator history.
3. Agent Guard allows `restart_service` on the first occurrence; the restart clears the pool briefly and the failure returns.
4. The verified failed outcome is recorded, so Agent Guard blocks `restart_service` on recurrence.
5. The leaked connections are found in PostgreSQL, the fixed build is verified, and the proven fix is reused on the next incident.

It also runs the same three incidents through a **stateless baseline** (restart first, no memory) for comparison.

Full write-up, measured results and boundaries: [docs/REAL_WORLD_DEMO.md](../../docs/REAL_WORLD_DEMO.md).

## Run it

```bash
npm ci
npm run demo:checkout
```

That command:

- starts an embedded PostgreSQL cluster on `127.0.0.1:55440` inside a temporary directory (no Docker, no root, deleted on exit);
- starts an ephemeral Relapse API on `127.0.0.1:8787` with the deterministic offline memory adapter and operator login;
- runs the stateless arm and the Relapse arm;
- prints the comparison, measured call latency and 17 checks; exits 0 only if every check passes.

Options:

```bash
# Use a running Relapse server (local dev server or the live deployment)
npm run demo:checkout -- --base https://relapse-k19v.onrender.com

# Write the full JSON run report
npm run demo:checkout -- --report docs/experiments/checkout-demo-2026-12-31-local.json
```

Environment variables:

| Variable | Purpose |
| --- | --- |
| `RELAPSE_URL` | Base URL of a running Relapse server (same as `--base`). |
| `RELAPSE_EMAIL`, `RELAPSE_PASSWORD` | Operator login. Without them the demo uses the public-demo visitor sandbox. |
| `RELAPSE_INGEST_SECRET` | Shared secret used to HMAC-sign the ingest webhook. |
| `DEMO_DATABASE_URL` | Use an existing PostgreSQL database instead of the embedded one. |
| `DEMO_PG_PORT` | Embedded PostgreSQL port (default `55440`). |
| `DEMO_RELAPSE_PORT` | Ephemeral Relapse API port (default `8787`). |

## What is inside

| File | Role |
| --- | --- |
| `checkout-service.mjs` | The checkout service: real PostgreSQL pool, the intentional leak, `restart`, `deploy({ mode })`, `inspectConnections`, and a local HTTP server. |
| `postgres-env.mjs` | Starts and removes the embedded PostgreSQL cluster. |
| `relapse.mjs` | Relapse integration: `@relapse/guard` SDK for `guard` and `record`, HTTP for signed ingest and the operator views. |
| `run.mjs` | Runs both arms and the checks; writes the JSON report. |

### Run the service on its own

```bash
node examples/checkout-api/checkout-service.mjs
# checkout-api demo on http://127.0.0.1:8788 (local isolated reproduction only)

curl -s -X POST http://127.0.0.1:8788/checkout -H 'content-type: application/json' -d '{"discountCode":"EXPIRED"}'   # 409, leaks one connection
curl -s http://127.0.0.1:8788/health           # pool inUse 5/5 after five expired checkouts
curl -s http://127.0.0.1:8788/diagnostics      # real pg_stat_activity rows for this service
curl -s -X POST http://127.0.0.1:8788/admin/restart        # recreates the pool (bug remains)
curl -s -X POST http://127.0.0.1:8788/admin/deploy -H 'content-type: application/json' -d '{"mode":"fixed"}'
```

The HTTP server binds to `127.0.0.1` only and has no authentication. It is a local reproduction, not a deployable service.

## Connect an existing Node.js service

The integration is two calls around any risky action: `guard()` before it runs, `record()` after you verify the result with your own probes.

```js
import { RelapseClient } from '@relapse/guard';

const relapse = new RelapseClient({ baseUrl: process.env.RELAPSE_URL });
await relapse.login(process.env.RELAPSE_EMAIL, process.env.RELAPSE_PASSWORD);

const request = {
  domain: 'sre',
  subject: 'checkout-api',
  context: { version: process.env.RELEASE_VERSION, signature: 'db-pool-exhaustion', env: 'nonprod' },
  proposedAction: 'restart_service',
};

const verdict = await relapse.guard(request);
if (verdict.verdict === 'block') {
  console.log('Blocked:', verdict.reason);
  console.log('Try instead:', verdict.alternatives.join(', ') || 'investigate before acting');
} else {
  await restartService();
  const healthy = await verifyCheckoutsAndPool();
  await relapse.record({
    domain: 'sre',
    subject: 'checkout-api',
    context: request.context,
    action: 'restart_service',
    outcome: healthy ? 'worked' : 'failed',
    note: 'Verified by checkout probes and pool checks after 60 seconds.',
  });
}
```

To report the incident itself, send a webhook payload to `POST /api/ingest/generic` (HMAC-signed when `RELAPSE_INGEST_SECRET` is set):

```bash
BODY='{"serviceId":"checkout-api","signatureId":"db-pool-exhaustion","version":"v2","severity":"critical","symptom":"Requests timeout during peak traffic","detail":"pool 5/5 in use"}'
SIG="$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$RELAPSE_INGEST_SECRET" -hex | awk '{print $2}')"
curl -s -X POST "$RELAPSE_URL/api/ingest/generic" \
  -H 'content-type: application/json' -H "x-relapse-signature: sha256=$SIG" -d "$BODY"
```

An ingest records the incident and returns a recommendation. It does **not** write a synthetic outcome into verified memory. Only `POST /api/outcome` (the verified result of an action that really ran) can ban or promote an action.

## Boundaries

- **Controlled real reproduction.** Real PostgreSQL, real connection pool, real leak, real restart and real fixed build. The service runs only in an isolated local environment.
- **Not production monitoring.** The alert arrives through the generic ingest webhook. Alertmanager and PagerDuty payload shapes are documented in [docs/samples/README.md](../../docs/samples/README.md), but no live customer monitoring stack is connected.
- **No infrastructure remediation.** Relapse never executes actions. The demo's worker executes actions only against its own local service. With `env: 'prod'`, the shipped policy escalates to the human approval queue instead of auto-running.
- **No customer adoption claimed.** This is a product demonstration and a controlled evaluation, not evidence that a real team uses or pays for Relapse.
