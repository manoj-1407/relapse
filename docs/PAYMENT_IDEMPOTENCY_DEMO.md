# Second practical scenario: payment duplicate charges after a timeout

Date: 2026-12-31. Status: **product demonstration with a controlled real reproduction**. Local run passes; live run waits for deploy. No customer has adopted Relapse yet.

## The customer and the problem

The same small e-commerce company also runs `payments-gateway`. During a sale, the card processor authorizes a payment but the response times out. The client retries with the same idempotency key. The handler writes a second charge and authorizes it again, so the customer is charged twice.

The first on-call response is a restart. It clears in-flight state, and the next retry duplicates the charge again. A stateless assistant proposes the same restart on every recurrence. Relapse remembers that the restart was verified as failed, blocks it, and points to the idempotency fix that was verified.

This is a different failure type, a different service and a different fix from the [checkout connection leak](REAL_WORLD_DEMO.md).

## What we built

- **`examples/payment-idempotency/payment-service.mjs`** — a real service with two PostgreSQL tables: `charges` and `processor_authorizations`.
  - The buggy handler inserts a pending charge, calls the processor, and leaves the pending row when the processor times out. It also generates a new processor key for every attempt. A client retry therefore creates a second charge and a second authorization.
  - The fixed handler keeps one charge per idempotency key, removes existing duplicates, enforces a unique index, and sends the client key to the processor so the authorization is reused.
  - The processor is a small local class with its own table. The first attempt per order authorizes the charge and then times out; later attempts return the stored authorization.
- **`examples/payment-idempotency/run.mjs`** — runs three incidents (Monday, Friday, two weeks later) through a stateless baseline and through Relapse, using the shipped `@relapse/guard` SDK, the HMAC-signed generic ingest webhook, and the operator read endpoints.
- **Catalog** — adds the `duplicate-charge` failure signature for `payments-gateway` and one ingest hint for "duplicate charge" / "charged twice". Production commit `5006f47` includes this signature.

Run it:

```bash
npm ci
npm run demo:payment
```

## The ten workflow steps, as they run

| Step | What happens in the demo | Real evidence in the local run |
| --- | --- | --- |
| 1. A service experiences an incident | Five payments time out after authorization; clients retry with the same idempotency key. | `charges` table: 10 rows for 5 orders; `processor_authorizations`: 10 rows; 5 orders have duplicate charges. |
| 2. Evidence is submitted | `POST /api/ingest/generic`, HMAC-signed. | Mapping: `payments-gateway / duplicate-charge / v2`. |
| 3. Relapse investigates and recommends | Ingest returns a catalog recommendation. | Incident 1: `restart_pods` (offline). Incidents 2 and 3: `rollback_deploy`. |
| 4. Unsuccessful remediation recorded | Guard allows `restart_service`. The restart clears state; the next retry duplicates again. | After restart: 5/5 orders have duplicate charges. Recorded `restart_service = failed`; the next guard call returns `BLOCK`. |
| 5. Same incident recurs in a new session | Friday: new session, same retry pattern. | 10 orders with duplicate charges; 20 charge rows; 20 processor authorizations. |
| 6. Relapse retrieves the previous failure | Guard recall returns the verified failed restart. | Evidence: `[verified] ... 'duplicate-charge' was not resolved by restart_service` and the recorded assertion. |
| 7. Agent Guard prevents repeating it | Guard returns `BLOCK`; the restart is not executed. | `restart_executed: false`. |
| 8. Evidence-backed investigation | The worker groups `charges` by order and finds more charge rows than idempotency keys. It deploys the idempotent build. | Example rows: `mon-001: 2 charge rows (1 captured), 1 idempotency key`. |
| 9. Improved remediation verified | 20 orders each get a timeout, a retry and a replay. The fixed build creates one charge and one authorization per order. | 20 orders, 20 first-attempt timeouts, 20 captured retries, 20/20 replays returned the same charge, 20 charge rows, 0 duplicates, 20 authorizations. Recorded `fix_charge_idempotency = worked`; Guard returns `ALLOW`. |
| 10. History visible in the operator interface | Read endpoints show history and retained outcomes. | `GET /api/session`: 3 incidents; `GET /api/memory`: `restart_service = failed`, `fix_charge_idempotency = worked` twice; `GET /api/lifecycle`: 3 entries. |

Incident 3 deploys the buggy build again by rollback. Guard blocks `restart_service` again and lists `fix_charge_idempotency` as a proven alternative. The worker applies it and verifies recovery again.

## Measured results (local, offline memory adapter)

Report: [experiments/payment-demo-2026-12-31-local.json](experiments/payment-demo-2026-12-31-local.json). Target: ephemeral API on `127.0.0.1:8789`, offline deterministic memory, embedded real PostgreSQL.

**17/17 checks passed.**

| Metric (3 incidents) | Stateless assistant | Relapse |
| --- | --- | --- |
| Failed remediation attempts | 3 | 1 |
| Repeated unsuccessful remediations | 2 | **0** (2 restarts blocked by Agent Guard) |
| Permanently resolved incidents | 0 | **2** (incidents 2 and 3 verified) |
| Root cause fixed | no | yes (verified twice) |

| Operation | Calls | Median | p95 | Worst |
| --- | --- | --- | --- | --- |
| `POST /api/guard` | 7 | 4 ms | 29 ms | 29 ms |
| `POST /api/ingest/generic` | 3 | 4 ms | 11 ms | 11 ms |
| `POST /api/outcome` | 3 | 3 ms | 6 ms | 6 ms |

Scripted arm wall clock: 316 ms stateless vs 774 ms Relapse. These are offline, scripted action loops. They are not production latency and not a measurement of human diagnosis time.

### Live run

Report: [experiments/payment-demo-2026-12-31-live.json](experiments/payment-demo-2026-12-31-live.json). Target: `https://relapse-k19v.onrender.com` on production commit `5006f47`, public-demo visitor sandbox, Hindsight + Gemini (`gemini-3.5-flash-lite`), PostgreSQL offline (`databaseOnline: false`). The isolated payment service and its PostgreSQL are local; the Relapse decisions, guard, ingest and outcomes come from the live API.

**17/17 checks passed.**

| Metric (3 incidents) | Stateless assistant | Relapse |
| --- | --- | --- |
| Failed remediation attempts | 3 | 1 |
| Repeated unsuccessful remediations | 2 | **0** (2 restarts blocked by Agent Guard) |
| Permanently resolved incidents | 0 | **2** |
| Root cause fixed | no | yes (verified twice) |

| Operation | Calls | Median | p95 | Worst |
| --- | --- | --- | --- | --- |
| `POST /api/guard` | 7 | 744 ms | 1460 ms | 1460 ms |
| `POST /api/ingest/generic` | 3 | 4465 ms | 4596 ms | 4596 ms |
| `POST /api/outcome` | 3 | 4119 ms | 4680 ms | 4680 ms |

Live latency includes real Gemini calls and Hindsight retain/recall. Scripted arm wall clock: 0.3 s stateless vs 29.6 s Relapse. These are scripted action loops, not human diagnosis time and not production service latency.

```bash
npm run demo:payment -- --base https://relapse-k19v.onrender.com --report docs/experiments/payment-demo-2026-12-31-live.json
```

The console prefers the newest live report when one exists. The live report is committed in the follow-up commit; the deployed console shows it after the next deploy.

## What this proves and what it does not

- It shows that the same Relapse loop works on a second, different failure type: a real payment bug, a real restart that fails to fix it, a real verified fix, and reuse after a rollback.
- It does **not** prove human time savings, real customer value, automatic production remediation, or that Relapse replaces an on-call team.
- It is one scripted comparison in an isolated environment, not a benchmark against SREs or competing products.
- This demo moves no money. The processor is local and writes only to the demo database.

## Boundaries

| Stage | Status |
| --- | --- |
| Simulated incidents | Existing product surfaces; unchanged. |
| Controlled real incident (this demo) | **Yes.** Real PostgreSQL, real duplicate rows, real buggy and fixed builds, isolated local environment. |
| Production monitoring integration | **Not connected.** The incident goes through the generic ingest webhook. |
| Actual infrastructure remediation | **Not done and not claimed.** Relapse never executes actions. With `env: 'prod'`, policy escalates to the human approval queue. |
| Real-world validation | **Not done.** Needs a design partner. |

See also: [integration guide](INTEGRATION_GUIDE.md), [console walkthrough](#console-walkthrough) below, and the [checkout case](REAL_WORLD_DEMO.md).

## Console walkthrough

The **Real incidents** tab in the operator console shows both saved cases (checkout and payment). It reads the saved JSON reports from `docs/experiments` through `GET /api/experiments/checkout` and `GET /api/experiments/payment`. The view is labelled recorded, makes no live calls, and shows the ten steps, the three incidents, the comparison and the latency table.

Screenshots from a local build: [checkout](screenshots/real-incidents-checkout.png), [payment](screenshots/real-incidents-payment.png).
