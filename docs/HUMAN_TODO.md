# Human todo

The coding agent finishes everything it can verify. This file is the honest list
of what it **cannot** do, why, and what a human must run or decide. Nothing here
is done; nothing here is faked.

## Needs live keys (Hindsight + a model)

These commands refuse to run and exit non-zero without `HINDSIGHT_API_KEY` and
`LLM_API_KEY`, so their output is never fabricated.

- [ ] **Set `HINDSIGHT_API_KEY` and `LLM_API_KEY` in the Render dashboard** (they
      are deliberately not in `render.yaml`). Then confirm `/api/config` reports
      `memoryMode: hindsight`, and that the console header badge reads
      **Hindsight (live)** and not **Offline mirror**.
- [ ] **Run `npm run proof`** against the live backend and approve that every
      step prints PASS (version, bank create, 6 retains, recall, reflect,
      directives, mental models, observation count).
- [ ] **Run `npm run experiment`** (version conflation). Approve the result. If
      it prints INCONCLUSIVE, enable observations on the bank and re-run. Only
      then publish `docs/experiments/hindsight-version-conflation.md`.
- [ ] **Run `npm run demo:coding`** once with a key and commit the result to
      `docs/experiments/coding-agent-<date>.md` with the model name, date and N.
      The committed run today is the **offline heuristic** run; it is labelled as
      such and must not be presented as a live result.
- [ ] **`npm run bank-template`** with a live key to regenerate
      `contrib/bank-template.json` from the real `exportBankTemplate` output
      (the schema validation already refuses a hand-written file).

## Needs a human, no code

- [ ] **Band Desktop**: use it for real to coordinate the build, take screenshots
      into `docs/band/`, and replace the TODO placeholders in `docs/BAND.md`.
      The agent must not invent Band usage.
- [ ] **Content guide deliverables** (article, social post, video) for every team
      member.
- [ ] **Outreach**: LinkedIn posts, Slack introductions, the Hindsight/Vectorize
      Slack and X, thanking the organisers and sponsors. Personal voice only.
- [ ] **Open the Hindsight cookbook PR** (draft is ready in
      `contrib/hindsight-cookbook/`) — only after the live experiment result is in.
- [ ] **GitHub repository settings**: description, topics (`hindsight`,
      `ai-agents`, `incident-response`, `sre`, `agent-memory`,
      `memory-poisoning`), pinned repo, a social preview image, and **branch
      protection on `main`** (require PR + green CI).
- [ ] **Tag `v1.0.0`** and publish release notes (the `CHANGELOG.md` entry is
      ready). Drafted locally; pushing the tag is a maintainer action.
- [ ] **Record the demo video** from the live site; test Plan B (laptop on a
      hotspot) from `docs/RUNBOOK.md`.

## Deferred by the agent (not blocked, a deliberate call)

- **Coverage upload with a threshold in CI.** Not added: it needs a new
  coverage dependency and a baseline the agent could not measure reliably in this
  environment, and a wrong threshold would make CI red on an unrelated change.
  Recommended next step: `@vitest/coverage-v8`, record the current numbers, then
  set the threshold one point below them.
- **Lighthouse scores are advisory.** They run as `warn`, not `error`, because
  the absolute score depends on the CI runner. The enforced accessibility gate is
  the axe check in Playwright (`e2e/a11y.spec.ts`), which is deterministic.
- **Live load test numbers.** `scripts/loadtest.mjs` runs locally; the numbers in
  `docs/benchmarking.md` are from a local run, not from production. Re-run
  against the hosted build and update the doc.
