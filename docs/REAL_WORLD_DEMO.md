# Real-world use case: recurring checkout connection exhaustion

Date: 2026-12-31. Status: **product demonstration with a controlled real reproduction**. No customer has adopted Relapse yet.

See also: the [second practical scenario](PAYMENT_IDEMPOTENCY_DEMO.md) (payment duplicate charges, a different failure type and fix), the [integration guide](INTEGRATION_GUIDE.md), and the **Real incidents** console tab, which replays both saved experiments as a labelled recorded walkthrough.

## The customer and the problem

A small e-commerce company runs a Node.js checkout API, PostgreSQL, Redis, Docker and a hosting provider (Render or AWS). The team has five developers and no dedicated SRE.

During sales, checkout requests start to time out. Each time, an on-call developer asks a general AI assistant. The assistant gives the same generic advice: restart the service, raise resources, check the database. The restart restores service for a few minutes, then the failure returns because the real cause is a connection leak on one error path.

Nobody remembers what was already tried. The same failed remediation is repeated on the next incident, and the team loses orders and engineering time.

## What we built

A runnable demonstration of this exact case:

- **`examples/checkout-api/`** — a real checkout service with a real PostgreSQL connection pool. An expired-discount checkout returns before releasing its reserved connection, so five such requests exhaust a pool of five. A restart recreates the pool but keeps the bug. The fixed build releases the connection in a `finally` block.
- **`examples/checkout-api/run.mjs`** — runs three incidents (Monday, Friday, two weeks later) through two policies on the same service:
  - a **stateless baseline** that has no memory and always proposes `restart_service`;
  - **Relapse**, where the verified failed restart is remembered, Agent Guard blocks it on recurrence, the leaked connections are inspected in PostgreSQL, the fix is verified and recorded, and the proven fix is reused later.
- **Relapse integration** — the demo uses the shipped TypeScript SDK (`@relapse/guard`) for `guard()` and `record()`, the HMAC-signed generic ingest webhook for the incident, and the same read endpoints as the operator console (`/api/session`, `/api/memory`, `/api/lifecycle`).

Run it with:

```bash
npm ci
npm run demo:checkout
```

See [examples/checkout-api/README.md](../examples/checkout-api/README.md) for options and the standalone service.

## The ten workflow steps, as they run

| Step | What happens in the demo | Real evidence in the run |
| --- | --- | --- |
| 1. A service experiences an incident | Five expired-discount checkouts reserve connections and do not release them; a normal checkout times out. | Pool `5/5` in use; PostgreSQL `pg_stat_activity` shows 5 connections for `checkout-api-demo` in state `idle in transaction`, last query `select code, expires_at from discount_codes where code = $1`; checkout returns `503 connection pool exhausted`. |
| 2. Evidence is submitted | `POST /api/ingest/generic` with service, signature, version, symptom and evidence; HMAC-signed when a secret is configured. | Mapping: `checkout-api / db-pool-exhaustion / v2`. The incident appears in session history. |
| 3. Relapse investigates and recommends | The ingest response includes the stateless and memory-backed catalog decisions. | Local run (offline): `restart_pods`; live run (Gemini): `kill_long_transactions`, reused from memory on incidents 2 and 3. |
| 4. Unsuccessful remediation recorded | Guard allows `restart_service` (no history). The restart restores five checkouts. The same traffic exhausts the pool again. | `POST /api/outcome` records `restart_service = failed`; a second guard call immediately returns `BLOCK` ("1 recorded failure"). |
| 5. Same incident recurs in a new session | Friday: a new Relapse client session signs in; the pool is exhausted again. | New login, same shared memory. |
| 6. Relapse retrieves the previous failure | Guard recall returns the failed restart as verified evidence. | Evidence: `[verified] ... not resolved by restart_service`; `[assertion] Restart cleared the pool briefly...`. |
| 7. Agent Guard prevents repeating it | Guard returns `BLOCK` for `restart_service`; the demo does not execute it. | Log: "Restart was NOT executed." |
| 8. Evidence-backed investigation | The worker queries `pg_stat_activity`: 5 connections held by `checkout-api-demo`, `idle in transaction`, last query on `discount_codes`. Then it deploys the fixed build. | Diagnosis: `5 × idle in transaction — select code, expires_at from discount_codes where code = $1`. |
| 9. Improved remediation verified | The fixed build handles 20 expired-discount checkouts and 10 normal checkouts; the pool returns to `0/5` with 0 leaked. Recorded as `fix_connection_leak = worked`. | Guard then returns `ALLOW` ("verified to work") and lists `fix_connection_leak` as an alternative. |
| 10. History visible in the operator interface | The same endpoints the console reads show the incident history and the retained outcomes. | `GET /api/session`: 3 ingested incidents; `GET /api/memory`: `restart_service = failed`, `fix_connection_leak = worked` ×2; `GET /api/lifecycle`: matching entries. |

Incident 3 (two weeks later) redeploys the leaky build by rollback. Guard blocks `restart_service` again and lists `fix_connection_leak` as a proven alternative. The worker applies it directly and verifies it again. No repeated failed action happens.

## Measured results

Two runs on 2026-12-31, same runner, 17 checks each:

| Run | Relapse target | Memory | Model | PostgreSQL | Result |
| --- | --- | --- | --- | --- | --- |
| Local | Ephemeral API on `127.0.0.1:8787`, operator login | Offline deterministic adapter | Heuristic | Embedded cluster, real | **17/17 checks passed** |
| Live | `https://relapse-k19v.onrender.com`, public-demo visitor sandbox (production commit `5006f47`) | Hindsight (live) | Gemini (`gemini-3.5-flash-lite`) | Embedded cluster, real | **17/17 checks passed** |

Full JSON reports: [local](experiments/checkout-demo-2026-12-31-local.json), [live](experiments/checkout-demo-2026-12-31-live.json).

### Stateless baseline vs Relapse (controlled, scripted run)

| Metric (3 incidents) | Stateless assistant | Relapse |
| --- | --- | --- |
| Remediation attempts | 3 (`restart_service` each time) | 3 (1 failed restart, 2 verified fixes) |
| Failed remediations | 3 | 1 (the first learning failure) |
| Repeated failed remediations | 2 | **0** (2 restarts blocked by Agent Guard) |
| Incidents permanently resolved | 0 | **2** (incidents 2 and 3; incident 1 was a temporary restart, verified failed) |
| Root cause fixed | no | yes (verified twice after two different deployments) |

### Relapse call latency

| Operation | Run | Calls | Median | p95 | Worst |
| --- | --- | --- | --- | --- | --- |
| `POST /api/guard` | Local | 7 | 3 ms | 25 ms | 25 ms |
| `POST /api/guard` | Live | 7 | 1067 ms | 1715 ms | 1715 ms |
| `POST /api/ingest/generic` | Local | 3 | 7 ms | 10 ms | 10 ms |
| `POST /api/ingest/generic` | Live | 3 | 2689 ms | 3371 ms | 3371 ms |
| `POST /api/outcome` | Local | 3 | 2 ms | 9 ms | 9 ms |
| `POST /api/outcome` | Live | 3 | 3720 ms | 3735 ms | 3735 ms |

Scripted arm wall clock: live 9.2 s stateless vs 34.7 s Relapse (measured on 2026-12-31 on commit `5006f47`). Live ingest includes real Gemini calls and Hindsight retain; guard includes Hindsight recall. The live number is the real integration cost of the memory loop, not a speed advantage. These are scripted action loops, not measurements of human diagnosis time.

### What this evaluation does and does not show

- It shows that on the same reproduced incident sequence, a stateless "restart first" policy repeats a failed remediation twice and never fixes the cause, while Relapse blocks the repeated restart, uses the recorded failure to change the next action, and directs the worker to a verified fix.
- It shows that the integration works with the real SDK, the signed webhook and the live Hindsight + Gemini deployment.
- It does **not** measure human engineers. It does **not** prove a reduction in real investigation time or real operator intervention with a customer. The scripted run's wall clock is extra context, not evidence of labour savings.
- It is one failure class, 3 incidents, one machine. The live run used production commit `5006f47` (public demo, no operator login, PostgreSQL offline with `database.errorCode: "schema"`).

## Defect found and fixed while building the demo

The first run failed 3 of 17 checks. `POST /api/ingest/:source` reused the incident simulator, which wrote its **synthetic** catalog outcome into the shared memory ledger as a verified outcome. Those simulated failures counted toward the guard's strike limit, so the guard escalated a proven fix and asked for human approval.

Fix in this branch: an ingest now records the incident history and returns the recommendation, but passes `persistOutcome = false` to `runIncident`, so it does not write a synthetic outcome. Only a real result sent to `POST /api/outcome` can ban or promote an action. Regression test: `server/test/ingest.test.ts` ("records incident history without inventing verified outcomes"). The `/api/incident` simulator still records simulated outcomes inside the caller's sandbox, as before.

The live run passed because the live model chose `kill_long_transactions`, which the catalog marks as working on v2, so no false failure entered the ledger. The fix is now live in production commit `5006f47`.

## Connect an existing application

### Node.js

The runnable example is [examples/checkout-api](../examples/checkout-api/README.md). The minimum integration is two calls around the remediation:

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
  // do not run the action; alternatives lists actions verified to work here
  useAlternatives(verdict.alternatives, verdict.reason, verdict.evidence);
} else {
  await restartService();
  const healthy = await verifyCheckoutsAndPool(); // your own real check
  await relapse.record({ ...request, action: 'restart_service', outcome: healthy ? 'worked' : 'failed' });
}
```

### Incident webhook

Alertmanager, PagerDuty and the generic template are mapped by `POST /api/ingest/:source`; see [samples/README.md](samples/README.md). When `RELAPSE_INGEST_SECRET` is set, the route requires an HMAC-SHA256 of the raw body in `x-relapse-signature`.

Alertmanager's `webhook_configs` cannot set that custom header directly. For a real Alertmanager setup, put a small relay in front of Relapse that adds the header (or keep `RELAPSE_INGEST_SECRET` unset and authenticate at the relay). The demo uses the generic webhook directly, which is the simplest path:

```yaml
receivers:
  - name: relapse-relay
    webhook_configs:
      - url: https://your-relay.internal/relapse
```

The relay signs the raw body with `RELAPSE_INGEST_SECRET` and forwards it to `https://<your-host>/api/ingest/alertmanager` with `x-relapse-signature: sha256=<hex>`.

### FastAPI (alternative)

```python
import os, httpx

RELAPSE = os.environ["RELAPSE_URL"]

def guard(subject: str, version: str, signature: str, action: str) -> dict:
    body = {
        "domain": "sre",
        "subject": subject,
        "context": {"version": version, "signature": signature, "env": "nonprod"},
        "proposedAction": action,
    }
    r = httpx.post(f"{RELAPSE}/api/guard", json=body, timeout=30)
    r.raise_for_status()
    return r.json()

def record(subject: str, version: str, signature: str, action: str, outcome: str) -> dict:
    body = {
        "domain": "sre",
        "subject": subject,
        "context": {"version": version, "signature": signature},
        "action": action,
        "outcome": outcome,  # "worked" or "failed", after your own verification
    }
    r = httpx.post(f"{RELAPSE}/api/outcome", json=body, timeout=30)
    r.raise_for_status()
    return r.json()
```

For an operator-auth deployment, add the `relapse_session` cookie from `POST /api/auth/login` to the client cookies. MCP clients can use the same contract through `guard_action` and `record_outcome` (see [GUARD.md](GUARD.md)).

## Simulated, controlled real, monitoring and remediation

| Stage | Status in this work |
| --- | --- |
| Simulated incidents (catalog scenarios, Incident lab, Watch Story) | Existing product surfaces; unchanged. |
| Controlled real incident (this demo) | **Yes.** Real PostgreSQL, real pool, real leak, real restart, real fixed build in an isolated local environment. |
| Production monitoring integration | **Not connected.** The demo submits through the existing generic ingest webhook. Alertmanager/PagerDuty payload mapping exists and is tested; no live monitoring stack is connected. |
| Actual infrastructure remediation | **Not done and not claimed.** Relapse never executes actions. The demo worker acts only on its own local service. With `env: 'prod'`, policy escalates to the human approval queue. |
| Real-world validation (real engineers on real incidents) | **Not done.** Requires a design partner running the integration on their own alert stream. |
| Commercial validation (a team pays) | **Not done.** No customer, pricing test or retention data exists. |

## Why use this instead of an ordinary AI assistant

A general assistant can suggest "restart the service" every time, and it cannot stop the next developer from doing it again. Relapse adds three things the assistant does not have:

1. **Enforceable negative memory.** A verified failed action on this service, signature and version is blocked before it runs, with its evidence. It is not a hint in a prompt.
2. **A feedback loop that requires proof.** Only a real verified result (`POST /api/outcome`) can ban or promote an action. A model's guess or an operator note cannot.
3. **Version and service scope.** The rule applies to the version it was learned on and can transfer to another service only on the same signature and version.

This is the narrow claim. Whether teams pay for it is still unproven; the next step is a design partner, not more features.

## Common questions

**Do we need to replace our on-call tool?** No. Keep PagerDuty or your alerting. Send the alert or incident to Relapse, and call Guard from the automation or agent that is about to run a remediation.

**Does Relapse restart our service?** No. Relapse returns a verdict and evidence. Your worker executes the action, verifies the result with your own checks, and reports the outcome. Human approval is required by policy for production actions.

**What if the model suggests a different fix?** Guard is independent of the model. It blocks any action with a verified failure and lists actions verified to work. In the live run, the catalog model suggested `kill_long_transactions`; the worker still guarded and recorded its own real action.

**What happens when PostgreSQL is offline?** In the live run the guard still worked from Hindsight and in-process memory, but durable incident history was unavailable (`database.online: false`). Production now reports `database.errorCode: "schema"`: PostgreSQL is reachable, but the schema migrations are not applied. Persistence across restarts stays blocked until a migration-role connection runs `npm run migrate` (steps in [HUMAN_TODO.md](HUMAN_TODO.md)).

## Console walkthrough and browser verification

The operator console has a **Real incidents** tab (`web/src/components/console/RealIncidents.tsx`). It loads the saved report through `GET /api/experiments/checkout` (and `GET /api/experiments/payment` for the second case) and shows:

- a labelled recorded header with the report file, date, target and check count;
- the boundaries (controlled reproduction, no infrastructure remediation, no customer, scripted comparison);
- the ten-step walkthrough with the saved evidence for each step, play/pause and step controls;
- the three incidents at a glance (guard verdict, action applied, recorded outcome, verification);
- the stateless-versus-Relapse table and the measured latency table.

It makes no live calls and does not claim human time savings.

Local build check (`PORT=3000`, offline memory, built `web/dist`):

- the tab rendered the checkout case from `checkout-demo-2026-12-31-live.json` and the payment case from `payment-demo-2026-12-31-local.json`;
- the walkthrough advanced to the saved evidence for both cases;
- screenshots: [checkout](screenshots/real-incidents-checkout.png), [payment](screenshots/real-incidents-payment.png);
- Watch Story (Judge tour) was rechecked in the same browser: recorded mode showed all five recorded steps with the `Recorded` banner and no live calls; live mode ran all five steps offline (first result in about 1 s, final Live proof at 5/5) with no error or skip ([screenshot](screenshots/watch-story-live-proof.png)).

Production browser check on `https://relapse-k19v.onrender.com/console` (commit `5006f47`, 2026-12-31):

- the **Real incidents** tab loaded and showed both cases as PASS;
- the checkout case showed `checkout-demo-2026-12-31-live.json` (17/17) with target `Hindsight (live) · Gemini (live) · public demo visitor sandbox`;
- the payment case showed `payment-demo-2026-12-31-local.json` (17/17) at this check. The new `payment-demo-2026-12-31-live.json` report is in the follow-up commit and appears after the next deploy;
- screenshots: [checkout production](screenshots/real-incidents-live-production.png), [payment production](screenshots/real-incidents-payment-live-production.png);
- Watch Story (`/console?tour=1`) ran against the live API and reached `5 / 5` with the Live proof step showing `Hindsight (live)`. A reload produced one 404 for an old scenario job; the tour started a new job and finished. Console error log had that one 404 only ([screenshot](screenshots/watch-story-live-production.png)).

PostgreSQL durability is still blocked: `/api/ready` returns 503 and `/api/config` reports `database.errorCode: "schema"`.

## Reproduce

```bash
npm ci
npm run demo:checkout -- --report docs/experiments/checkout-demo-2026-12-31-local.json
npm run demo:checkout -- --base https://relapse-k19v.onrender.com --report docs/experiments/checkout-demo-2026-12-31-live.json
npm run demo:payment -- --report docs/experiments/payment-demo-2026-12-31-local.json
npm run demo:payment -- --base https://relapse-k19v.onrender.com --report docs/experiments/payment-demo-2026-12-31-live.json
```

Each live run writes to a fresh public-demo visitor sandbox. It needs no credentials and does not touch the operator account. Both live runs passed 17/17 checks on production commit `5006f47`.
