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
