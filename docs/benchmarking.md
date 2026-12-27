# Reproducible benchmark

Run the deterministic benchmark from the repository root:

```sh
npm ci
npm run benchmark
```

The runner starts the API with `RELAPSE_OFFLINE=1`, loads every registered scenario, and repeats each scenario five times by default. It reports aggregate resolution rate, simulated mean time to resolution, repeated mistakes, escalations, memory hits, and median/p95 request latency. It can write the same JSON report to a file:

```sh
BENCHMARK_ROUNDS=10 BENCHMARK_OUTPUT=benchmark.json npm run benchmark
```

`BENCHMARK_ROUNDS` must be an integer from 1–20; invalid values fail instead of silently producing an empty report. Each round creates fresh scenario memory banks through the scenario runner. Stateless and memory-backed paths receive the same incident timeline.

## Interpretation

- Resolution rate is resolved incidents divided by total incidents.
- Simulated MTTR is the sum of scenario-assigned remediation minutes divided by incidents. It is not measured wall-clock recovery time.
- Repeated mistakes are repeated identical failed decisions within a scenario run.
- Memory hit rate is the proportion of incidents where the decision path reports memory use.
- Request latency measures the complete local scenario API request, not individual model inference latency.

The default benchmark is an offline deterministic regression test. It is not a production load test, an external customer workload, a statistical generalization claim, or evidence of live infrastructure remediation. Use production telemetry and a separately controlled load environment for those claims.

# Load test (a crowded demo)

Run the load test from the repository root:

```sh
npm run loadtest
```

It starts the API with `RELAPSE_OFFLINE=1 RELAPSE_BENCHMARK=1` and drives three routes at 50 concurrent connections for 10 seconds each with [autocannon](https://github.com/mcollina/autocannon): a liveness read (`GET /api/health`), a config read (`GET /api/config`), and the scenario write path (`POST /api/scenario`) that every judge's "Run comparison" click hits. It fails with exit code 1 if any route returns a 5xx.

Tune it with environment variables and capture the JSON report:

```sh
LOADTEST_CONNECTIONS=100 LOADTEST_SECONDS=30 LOADTEST_OUTPUT=docs/loadtest.json npm run loadtest
```

## Result (2026-12-27, Windows, single host)

Single process, 50 connections, 10 seconds per route:

| Route | Requests | Req/s | p50 | p97.5 | p99 | non-2xx | 5xx | Timeouts |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| GET /api/health | 44336 | 4434 | 9 ms | 30 ms | 45 ms | 0 | 0 | 0 |
| GET /api/config | 47919 | 4792.2 | 9 ms | 21 ms | 27 ms | 0 | 0 | 0 |
| POST /api/scenario | 1405 | 140.5 | 319 ms | 599 ms | 623 ms | 0 | 0 | 0 |

Reads serve at roughly 4.4–4.8k req/s. The scenario write path is deliberately heavier — each call replays a full incident timeline against a fresh memory bank — and sustains ~140 req/s with a 319 ms median. Across all three routes there were **zero non-2xx, zero 5xx, and zero timeouts**, so a room of judges clicking at once is absorbed without a server error; excess demand is shed as a labelled `429`, never a 5xx.

autocannon reports the 97.5th percentile, so the p95 column above is the p97.5 value. The per-IP write limiter is intentionally lifted under `RELAPSE_BENCHMARK` — a real crowd arrives from many distinct IPs, so a single-host test would otherwise measure the shedder rather than serving capacity. The limiter itself is covered by tests, not by this test.

This is a single-host, same-machine measurement, not a cloud capacity claim and not a model-inference measurement. It exercises the deterministic offline path; live LLM latency is bounded separately by the concurrency gate and circuit breaker described in `docs/RUNBOOK.md`.

