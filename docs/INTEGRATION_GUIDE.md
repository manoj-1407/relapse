# Integration guide: add Relapse to an existing engineering workflow

This is the concrete path for a team that already has alerting, an on-call process, and a way to run a remediation (a script, a worker, or an agent). Relapse is **advisory and enforcing only at the guard call**: it returns a verdict and evidence, and your system executes the action.

The runnable references are [examples/checkout-api](../examples/checkout-api/README.md) (Node.js) and [examples/payment-idempotency](../examples/payment-idempotency/README.md) (payment). Both use the shipped SDK for `guard` / `record` and the generic ingest webhook for the incident.

## 1. Decide the four names

Relapse blocks and recalls on an exact key:

| Field | Example | Rule |
| --- | --- | --- |
| `subject` / `serviceId` | `checkout-api` | The service or pipeline that is acting. Must match the catalog service if you use alert ingest. |
| `signature` / `signatureId` | `db-pool-exhaustion` | The failure class, not the symptom text. Use an existing catalog signature or add one to `server/src/catalog.ts`. |
| `version` | `v2` | The release the action is about to run against. A fix proven on another version is `stale`, not proof. |
| `action` | `restart_service` | One stable action id for the remediation. Record what really ran. |

If you use the generic ingest route, the service and signature must exist in the catalog and the service must list the signature. Otherwise the route returns 422 with a clear error. You can add a signature (see `duplicate-charge` in `server/src/catalog.ts`) before deploying.

## 2. Connect incident intake

Send the alert to Relapse when monitoring fires:

```bash
BODY='{"serviceId":"checkout-api","signatureId":"db-pool-exhaustion","version":"v2","severity":"critical","symptom":"Requests timeout during peak traffic","detail":"pool 5/5 in use"}'
SIG="$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$RELAPSE_INGEST_SECRET" -hex | awk '{print $2}')"
curl -s -X POST "$RELAPSE_URL/api/ingest/generic" \
  -H 'content-type: application/json' \
  -H "x-relapse-signature: sha256=$SIG" \
  -d "$BODY"
```

The response contains `mapping` (what Relapse read and inferred) and the `off` / `on` decisions for the incident. The incident is added to your session history and a recommendation is returned.

**What ingest does not do:** it never writes a synthetic outcome to verified memory. Only `POST /api/outcome` can ban or promote an action. This matters: a catalog guess must not become "verified".

### Alertmanager or PagerDuty

- The route maps native Alertmanager v4 and PagerDuty payloads: `POST /api/ingest/alertmanager`, `POST /api/ingest/pagerduty`. Samples are in [docs/samples](samples/README.md).
- Alertmanager cannot set the `x-relapse-signature` header directly. Put a small relay in front of Relapse that computes the HMAC of the raw body, or terminate the shared-secret check at the relay. Keep `RELAPSE_INGEST_SECRET` set on Relapse in either case.
- PagerDuty webhook signing uses a different scheme. Use a relay that verifies PagerDuty's signature and then signs the forwarded body with `RELAPSE_INGEST_SECRET`.

```yaml
receivers:
  - name: relapse-relay
    webhook_configs:
      - url: https://your-relay.internal/relapse
```

The relay forwards to `https://<your-host>/api/ingest/alertmanager` with `x-relapse-signature: sha256=<hex>`.

## 3. Guard before the action runs

Put one call in front of **every** remediation that could be repeated. If the verdict is `block`, do not run the action; use `alternatives` or investigate. If it is `escalate`, send it to the approval queue; do not auto-run. If it is `stale`, the old success does not apply to this version.

### Node.js (SDK)

```js
import { RelapseClient } from '@relapse/guard';

const relapse = new RelapseClient({ baseUrl: process.env.RELAPSE_URL });
// Operator-auth deployment:
await relapse.login(process.env.RELAPSE_EMAIL, process.env.RELAPSE_PASSWORD);
// Public-demo sandbox: skip login; the client keeps the visitor cookie.

const request = {
  domain: 'sre',
  subject: 'checkout-api',
  context: { version: process.env.RELEASE_VERSION, signature: 'db-pool-exhaustion', env: 'nonprod' },
  proposedAction: 'restart_service',
};

const verdict = await relapse.guard(request);
if (verdict.verdict === 'block') {
  console.log('Blocked:', verdict.reason);
  console.log('Verified alternatives:', verdict.alternatives.join(', ') || 'none — investigate');
} else if (verdict.verdict === 'escalate') {
  console.log('Waiting for human approval:', verdict.reason);
} else {
  await restartService();
  const healthy = await verifyCheckoutsAndPool(); // your own real check
  await relapse.record({
    ...request,
    context: request.context,
    action: 'restart_service',
    outcome: healthy ? 'worked' : 'failed',
    note: 'Verified by checkout probes and pool checks after 60 seconds.',
  });
}
```

### Python (FastAPI worker or script)

```python
import os, httpx

RELAPSE = os.environ["RELAPSE_URL"]

def guard(subject: str, version: str, signature: str, action: str, env: str = "nonprod") -> dict:
    r = httpx.post(
        f"{RELAPSE}/api/guard",
        json={
            "domain": "sre",
            "subject": subject,
            "context": {"version": version, "signature": signature, "env": env},
            "proposedAction": action,
        },
        timeout=30,
    )
    r.raise_for_status()
    return r.json()

def record(subject: str, version: str, signature: str, action: str, outcome: str) -> dict:
    r = httpx.post(
        f"{RELAPSE}/api/outcome",
        json={
            "domain": "sre",
            "subject": subject,
            "context": {"version": version, "signature": signature},
            "action": action,
            "outcome": outcome,  # "worked" or "failed", after your own verification
        },
        timeout=30,
    )
    r.raise_for_status()
    return r.json()
```

For an operator-auth deployment, send the `relapse_session` cookie from `POST /api/auth/login` on those requests. For the cookie header details, see `packages/sdk/src/index.ts` (`cookies` option).

### Agent or MCP client

MCP clients get the same contract through `guard_action`, `record_outcome`, `recommend_action` and `explain_verdict`. See [GUARD.md](GUARD.md). A coding agent can also use the same guard before applying a patch.

## 4. Execute, verify, then record

1. Execute the action with your own tooling. Relapse never executes it. `POST /api/execute` consumes an approval once and is **simulated**; it does not change infrastructure.
2. Verify with real probes (synthetic checkout requests, row counts, health endpoints, error rates). A completed command is not a resolved incident.
3. Call `POST /api/outcome` with `worked` or `failed` and a short note. The first verified failure of an action on a service + signature + version makes Agent Guard block that action; a verified success makes it a proven alternative. After 3 distinct failed fixes for one signature+version, the policy escalates to a human.
4. In production, use `env: 'prod'`. The shipped policy escalates production actions to the approval queue (`GET /api/approvals`, `POST /api/approvals/decide`). A human approves once; execution authorization is single-use.

## 5. Read the history

The same endpoints the console reads:

| Endpoint | Use |
| --- | --- |
| `GET /api/session` | Incidents ingested in this session. |
| `GET /api/memory` | Exact outcome ledger and retained memories. |
| `GET /api/lifecycle` | Verified / stale status, contradictions, provenance. |
| `GET /api/audit` | Append-only audit trail (operator only, when PostgreSQL is online). |
| `GET /api/incidents` | Durable incident history (operator only, PostgreSQL). |

The console has a **Real incidents** tab that replays the saved checkout and payment experiments as a recorded walkthrough (`GET /api/experiments/checkout`, `GET /api/experiments/payment`). The **Agent Guard** page lets you try a request by hand; **Memory explorer** shows the ledger and lifecycle.

## 6. Roll out safely

1. **Shadow mode (1–2 weeks):** send alerts to Relapse and log the guard verdict, but keep your current response. Compare what Relapse would block with what the team actually did.
2. **Non-production enforcement:** run `env: 'nonprod'` in a staging or isolated service. Use the runnable examples as the template. Confirm that failed actions are recorded and blocked on a second incident.
3. **Production with approval:** set `env: 'prod'`. Every action goes to the approval queue. An operator approves the first few. Record outcomes after real verification.
4. **Measure:** repeat-failure count, time to verified resolution, and how often a human had to step in. Do not claim savings before you measure them.

## 7. Deployment and operations

- Requirements: a Relapse deployment reachable from your worker; `RELAPSE_URL`; `RELAPSE_INGEST_SECRET` if you sign ingest; operator credentials for a private deployment, or the public-demo visitor sandbox for a trial.
- Persistence: set `DATABASE_URL` (restricted runtime login in role `relapse_app`) and run `npm run migrate` with `DATABASE_MIGRATION_URL`. The `/api/ready` endpoint reports 200 only when the database is reachable. Without it, session state is process-local and lost on restart.
- Memory: Hindsight keys (`HINDSIGHT_API_KEY`, `LLM_API_KEY`) are set in the deployment environment. Without them Relapse runs the offline deterministic adapter; that is useful for a trial, not for production recall.
- Rate limits: writes are limited per client and per endpoint. The ingest/guard/outcome contract returns 429 with `retry-after`. Do not retry a blocked action; retry only transient 5xx/network errors.
- Latency: guard calls include Hindsight recall. The latest checkout live run (commit `5006f47`, 2026-12-31) measured guard median 1067 ms / p95 1715 ms; ingest median 2689 ms / p95 3371 ms; outcome median 3720 ms / p95 3735 ms. Put guard on the critical path only where a few seconds are acceptable, or pre-warm with the alert ingest.

## 8. Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| 401 / 403 on guard or outcome | No session cookie, or wrong cookies | Log in and reuse the cookie; in the SDK pass `cookies` or call `login`. |
| 422 from ingest | Unknown service/signature, or the service does not list the signature | Check the response `error`; use a catalog signature or add one. |
| 422/400 on signature | HMAC computed over a different body or wrong secret | Sign the exact raw body; header is `sha256=<hex>` or bare hex. |
| 429 | Write rate limit | Wait `retry-after`; do not loop on a blocked action. |
| Guard blocks too early | A real failure was recorded earlier | That is intended. Check evidence and alternatives; fix the root cause or use a new action. |
| Different decisions from another session | Different memory scope (visitor sandbox or bank) | Reuse the same cookie/session; check `/api/config` for `bank`. |
| History missing after restart | Production PostgreSQL schema is not initialized | Check `/api/config` → `database.errorCode` and `/api/ready`; run `npm run migrate` with a migration-role connection. |

## 9. What Relapse does not do

- It does not execute infrastructure changes or move money.
- It does not connect to a customer's monitoring stack by itself; you send alerts or use the samples and a relay.
- It does not guarantee recall. Hindsight recall is semantic; the exact ledger covers current-process runs, and PostgreSQL provides durable history when online.
- It does not replace on-call judgement. It blocks a proven-failed action and shows the evidence; a human still owns production changes.
