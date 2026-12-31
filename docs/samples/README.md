# Alert ingestion samples

These payloads feed `POST /api/ingest/<source>` where `<source>` is one of
`alertmanager`, `pagerduty` or `generic`. The route maps a real webhook to a
catalog incident (service + failure signature + running version) and returns the
same off/on decision pair the Incident lab shows, so an inbound alert produces a
decision trace without a human re-typing the incident.

Every field the mapper had to infer rather than read from the payload is listed
in `mapping.inferred`. A payload that cannot be mapped is a `422`, never a
silently wrong incident.

An ingest records the incident in the session history and returns a
recommendation. It does **not** write a synthetic outcome into verified memory:
only `POST /api/outcome` (the real verified result of an action that ran) can ban
or promote an action. The [checkout-api demo](../../examples/checkout-api/README.md)
and the [payments-gateway demo](../../examples/payment-idempotency/README.md)
use this route end to end. The [integration guide](../INTEGRATION_GUIDE.md) shows
the signed webhook and a relay for Alertmanager.

## Generic template (works out of the box)

```bash
curl -s -X POST http://localhost:8787/api/ingest/generic \
  -H 'content-type: application/json' \
  --data @docs/samples/generic.json
```

## Alertmanager webhook

Point an Alertmanager `webhook_config` receiver at the URL:

```yaml
receivers:
  - name: relapse
    webhook_configs:
      - url: https://<your-host>/api/ingest/alertmanager
```

Or replay a saved payload by hand:

```bash
curl -s -X POST http://localhost:8787/api/ingest/alertmanager \
  -H 'content-type: application/json' \
  --data @docs/samples/alertmanager.json
```

## PagerDuty event

```bash
curl -s -X POST http://localhost:8787/api/ingest/pagerduty \
  -H 'content-type: application/json' \
  --data @docs/samples/pagerduty.json
```

## Requiring a signature

Set `RELAPSE_INGEST_SECRET` on the deployment to require an HMAC-SHA256 of the
raw request body in `x-relapse-signature`. The header may be `sha256=<hex>` or a
bare `<hex>`.

```bash
SECRET="$(printf '%s' "$(cat docs/samples/generic.json)")"
SIG="$(printf '%s' "$SECRET" | openssl dgst -sha256 -hmac "$RELAPSE_INGEST_SECRET" -hex | awk '{print $2}')"
curl -s -X POST http://localhost:8787/api/ingest/generic \
  -H 'content-type: application/json' \
  -H "x-relapse-signature: sha256=$SIG" \
  --data @docs/samples/generic.json
```

When `RELAPSE_INGEST_SECRET` is unset, ingest falls back to the operator session
(or the open public-demo sandbox), matching the rest of the mutating API.

## Action adapters

`GET /api/actions/adapters` lists the adapters; append `?adapter=dryRunKubectl`
to an ingest call to get the equivalent kubectl command printed in the response.
Nothing in Relapse executes remediation against live infrastructure — the
`dryRunKubectl` adapter only prints the command for a human to review.
