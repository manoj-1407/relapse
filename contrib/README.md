# contrib

Everything under `contrib/` is meant to be reusable **outside** the Relapse app — a
cookbook entry for Hindsight, a bank template you can import into your own bank, and the
runnable example that goes with it.

## Hindsight cookbook

- [`hindsight-cookbook/relapse.md`](hindsight-cookbook/relapse.md) — "outcome memory with
  version scope and evidence ranking": the three disciplines that keep remediation memory
  from conflating versions, laundering human assertions into bans, or starving the model of
  evidence.
- [`hindsight-cookbook/example.ts`](hindsight-cookbook/example.ts) — a runnable example that
  retains version-scoped outcomes and proves a `v1` recall never leaks `v2` evidence:

  ```bash
  HINDSIGHT_API_KEY=... npx tsx contrib/hindsight-cookbook/example.ts
  ```

## Bank template

`bank-template.json` is the **real** export of Relapse's Hindsight bank setup — its mission,
disposition, directives and mental models — in Hindsight's bank-template manifest format. It
is generated, never hand-written:

```bash
HINDSIGHT_API_KEY=... npm run bank-template     # writes contrib/bank-template.json
```

The script refuses to run against the offline mirror, validates the manifest against
`GET /v1/bank-template-schema` before writing, and fails loudly on any unexpected shape.

To import it into your own bank:

```bash
curl -X POST "$HINDSIGHT_BASE_URL/v1/default/banks/<your-bank>/import" \
  -H "Authorization: Bearer $HINDSIGHT_API_KEY" \
  -H "Content-Type: application/json" \
  --data @contrib/bank-template.json
```

> The template is only as current as the last live export. Regenerate it after you change
> the bank mission, disposition, directives or mental models in Relapse.
